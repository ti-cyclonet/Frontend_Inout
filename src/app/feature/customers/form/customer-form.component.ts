import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule, FormBuilder, FormGroup, Validators } from '@angular/forms';
import { CustomersService } from '../../../shared/services/customers.service';
import { firstValueFrom } from 'rxjs';
import Swal from 'sweetalert2';
import { decodeJwtPayload } from '../../../shared/utils/jwt.util';

@Component({
  selector: 'app-customer-form',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  templateUrl: './customer-form.component.html',
  styleUrls: ['./customer-form.component.css']
})
export class CustomerFormComponent {
  @Input() isModal = false;
  @Output() customerCreated = new EventEmitter<void>();
  @Output() formCancelled = new EventEmitter<void>();
  
  customerForm: FormGroup;
  loading = false;
  
  documentTypes = [
    { value: 'CC', label: 'Cédula de Ciudadanía' },
    { value: 'CE', label: 'Cédula de Extranjería' },
    { value: 'NIT', label: 'NIT' },
    { value: 'PP', label: 'Pasaporte' }
  ];
  
  constructor(
    private fb: FormBuilder,
    private customersService: CustomersService
  ) {
    this.customerForm = this.fb.group({
      email: ['', [Validators.required, Validators.email]],
      personType: ['N'],
      businessName: [''],
      contactPerson: [''],
      phone: [''],
      address: [''],
      documentType: ['CC'],
      documentNumber: [''],
      documentDv: [''],
      firstName: [''],
      secondName: [''],
      firstSurname: [''],
      secondSurname: [''],
      birthDate: [''],
      maritalStatus: [''],
      sex: ['']
    });
    
    // Watch person type changes
    this.customerForm.get('personType')?.valueChanges.subscribe(value => {
      if (value === 'J') {
        this.customerForm.patchValue({ documentType: 'NIT' });
        this.customerForm.get('documentType')?.disable();
      } else {
        this.customerForm.patchValue({ documentType: 'CC' });
        this.customerForm.get('documentType')?.enable();
      }
    });
    
    // Set initial document type based on person type
    const initialPersonType = this.customerForm.get('personType')?.value;
    if (initialPersonType === 'J') {
      this.customerForm.patchValue({ documentType: 'NIT' });
      this.customerForm.get('documentType')?.disable();
    }
  }
  
  get isNaturalPerson() {
    return this.customerForm.get('personType')?.value === 'N';
  }
  
  get isLegalEntity() {
    return this.customerForm.get('personType')?.value === 'J';
  }
  
  /**
   * Los clientes del negocio viven en Authoriza (usuario dependiente del tenant
   * con el rol clienteInout): es de ahí que se lee la lista. Si el correo ya
   * tiene cuenta, se vincula al negocio y se le asigna el rol.
   */
  async onSubmit() {
    if (this.customerForm.invalid || this.loading) return;
    const v = this.customerForm.getRawValue();
    const juridica = v.personType === 'J';
    const missing = !String(v.documentNumber || '').trim()
      ? 'el número de documento'
      : juridica
        ? (!v.businessName?.trim() ? 'la razón social' : !v.contactPerson?.trim() ? 'la persona de contacto' : !v.phone?.trim() ? 'el teléfono' : '')
        : (!v.firstName?.trim() ? 'el primer nombre' : !v.firstSurname?.trim() ? 'el primer apellido' : '');
    if (missing) {
      Swal.fire({ icon: 'warning', title: 'Falta un dato', text: `Escribe ${missing}.`, confirmButtonColor: '#0066CC' });
      return;
    }

    this.loading = true;
    try {
      const token = sessionStorage.getItem('token') || sessionStorage.getItem('authToken');
      const payload = token ? decodeJwtPayload(token) : null;
      const tenantId = payload?.tenantId || payload?.basicDataId || null;
      if (!tenantId) throw new Error('No se pudo identificar tu negocio. Cierra sesión y vuelve a ingresar.');
      const contract: any = await firstValueFrom(this.customersService.getTenantContract(tenantId));
      const contractId = contract?.contractId;
      if (!contractId) throw new Error('No se encontró el contrato de InOut de tu negocio.');
      const roles: any[] = await firstValueFrom(this.customersService.getRoleAvailability(contractId));
      const role = (roles || []).find((r) => (r.role?.strName || r.strName || r.name) === 'clienteInout');
      const roleId = role?.role?.id || role?.roleId || role?.id;
      if (!roleId) throw new Error('Tu plan no tiene el rol de cliente disponible.');

      const email = String(v.email).trim().toLowerCase();
      const exists: any = await firstValueFrom(this.customersService.checkEmailExists(email));
      if (exists?.exists) {
        const details: any = await firstValueFrom(this.customersService.getUserDetailsByEmail(email)).catch(() => ({}));
        const userId = details?.userId || exists?.userId;
        if (!userId) throw new Error('Ese correo ya tiene cuenta, pero no se pudo vincular. Agrégalo desde Usuarios.');
        await firstValueFrom(this.customersService.createUserDependency(tenantId, userId)).catch(() => null); // puede ya existir
        await firstValueFrom(this.customersService.assignRole(userId, roleId, contractId));
      } else {
        const phone = String(v.phone || '').trim();
        await firstValueFrom(this.customersService.createDependentUser({
          email,
          personType: v.personType,
          documentType: juridica ? 'NIT' : v.documentType,
          documentNumber: juridica && v.documentDv ? `${v.documentNumber}-${v.documentDv}` : String(v.documentNumber).trim(),
          naturalPersonData: juridica ? undefined : {
            firstName: v.firstName.trim(),
            secondName: v.secondName?.trim() || undefined,
            firstSurname: v.firstSurname.trim(),
            secondSurname: v.secondSurname?.trim() || undefined,
            birthDate: v.birthDate || undefined,
            maritalStatus: v.maritalStatus || undefined,
            sex: v.sex || undefined,
            phone: phone || undefined,
          },
          legalEntityData: juridica ? {
            businessName: v.businessName.trim(),
            contactName: v.contactPerson.trim(),
            contactEmail: email,
            contactPhone: phone,
          } : undefined,
          roleId,
        }));
      }
      this.loading = false;
      Swal.fire({ icon: 'success', title: 'Cliente creado', text: exists?.exists ? 'El correo ya tenía cuenta: quedó vinculado como cliente de tu negocio.' : 'El cliente quedó registrado.', confirmButtonColor: '#0066CC', timer: 2200, showConfirmButton: false });
      this.customerCreated.emit();
      this.customerForm.reset({ personType: 'N', documentType: 'CC' });
    } catch (err: any) {
      this.loading = false;
      const msg = err?.error?.message || err?.message || 'No se pudo crear el cliente.';
      Swal.fire({ icon: 'error', title: 'No se creó el cliente', text: Array.isArray(msg) ? msg.join('. ') : msg, confirmButtonColor: '#0066CC' });
    }
  }

  onCancel() {
    this.formCancelled.emit();
  }
}