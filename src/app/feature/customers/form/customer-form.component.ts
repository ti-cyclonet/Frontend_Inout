import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule, FormBuilder, FormGroup, Validators } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import Swal from 'sweetalert2';
import { CustomersService } from '../../../shared/services/customers.service';
import { decodeJwtPayload } from '../../../shared/utils/jwt.util';

/** Rol con el que Authoriza marca a los clientes del negocio (lo lee la lista de clientes). */
const CLIENT_ROLE = 'clienteInout';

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
      documentType: ['CC'],
      documentNumber: ['', Validators.required],
      documentDv: [''],
      firstName: ['', Validators.required],
      secondName: [''],
      firstSurname: ['', Validators.required],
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
      this.applyPersonValidators(value);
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
  
  /** Natural: nombre y apellido; jurídica: razón social, contacto, teléfono y DV (lo exige Authoriza). */
  private applyPersonValidators(type: string): void {
    const natural = ['firstName', 'firstSurname'];
    const legal = ['businessName', 'contactPerson', 'phone', 'documentDv'];
    for (const k of natural) this.customerForm.get(k)?.setValidators(type === 'J' ? null : Validators.required);
    for (const k of legal) this.customerForm.get(k)?.setValidators(type === 'J' ? Validators.required : null);
    [...natural, ...legal].forEach((k) => this.customerForm.get(k)?.updateValueAndValidity({ emitEvent: false }));
  }

  /**
   * El cliente es un usuario de Authoriza, dependiente del negocio, con el rol
   * clienteInout: es lo que lee la lista de clientes (antes se guardaba en una
   * tabla local de InOut que nadie leía y el cliente no aparecía). Si el correo
   * ya tiene cuenta en CycloNet, se vincula esa cuenta como cliente.
   */
  async onSubmit(): Promise<void> {
    if (this.customerForm.invalid) { this.customerForm.markAllAsTouched(); return; }
    this.loading = true;
    try {
      const token = sessionStorage.getItem('token') || sessionStorage.getItem('authToken') || '';
      const jwt = token ? decodeJwtPayload(token) : null;
      const tenantId = jwt?.tenantId || jwt?.basicDataId;
      if (!tenantId) throw new Error('No se pudo leer tu cuenta. Cierra sesión y vuelve a ingresar.');
      const contract = await firstValueFrom(this.customersService.getTenantContract(tenantId));
      const contractId = contract?.contractId;
      if (!contractId) throw new Error('No encontramos el contrato de InOut de tu cuenta.');
      const roles = await firstValueFrom(this.customersService.getRoleAvailability(contractId));
      const client = (roles || []).find((r: any) => r.role?.strName === CLIENT_ROLE);
      if (!client) throw new Error('Tu plan no incluye clientes registrados.');
      if (client.available !== undefined && client.available <= 0) throw new Error('Llegaste al número de clientes que permite tu plan.');

      const v = this.customerForm.getRawValue();
      const email = String(v.email).trim().toLowerCase();
      const check = await firstValueFrom(this.customersService.checkEmailExists(email)).catch(() => ({ exists: false }));
      let linked = false;
      if (check?.exists) {
        const user = await firstValueFrom(this.customersService.getUserDetailsByEmail(email));
        const userId = user?.userId || user?.id || check?.userId;
        if (!userId) throw new Error('Ese correo ya tiene cuenta, pero no pudimos vincularla. Agrégalo desde Usuarios.');
        // La dependencia puede existir ya (p. ej. era cliente antes): igual se asigna el rol
        await firstValueFrom(this.customersService.createUserDependency(tenantId, userId)).catch(() => undefined);
        await firstValueFrom(this.customersService.assignRole(userId, client.role.id, contractId));
        linked = true;
      } else {
        const legal = v.personType === 'J';
        const clean = (x: any) => (typeof x === 'string' && x.trim() ? x.trim() : undefined);
        await firstValueFrom(this.customersService.createDependentUser({
          email,
          personType: v.personType,
          documentType: legal ? 'NIT' : v.documentType,
          documentNumber: legal ? `${String(v.documentNumber).trim()}-${String(v.documentDv).trim()}` : String(v.documentNumber).trim(),
          naturalPersonData: legal ? undefined : {
            firstName: v.firstName.trim(), secondName: clean(v.secondName), firstSurname: v.firstSurname.trim(), secondSurname: clean(v.secondSurname),
            birthDate: clean(v.birthDate), maritalStatus: clean(v.maritalStatus), sex: clean(v.sex), phone: clean(v.phone),
          },
          legalEntityData: legal ? {
            businessName: v.businessName.trim(), contactName: v.contactPerson.trim(), contactEmail: email, contactPhone: String(v.phone).trim(),
          } : undefined,
          roleId: client.role.id,
        }));
      }
      this.loading = false;
      Swal.fire({
        customClass: { popup: 'io-swal' }, icon: 'success', timer: 2200, showConfirmButton: false,
        title: linked ? 'Cliente vinculado' : 'Cliente creado',
        text: linked ? 'Ese correo ya tenía cuenta en CycloNet: quedó como cliente de tu negocio.' : 'Ya aparece en tu lista de clientes.',
      });
      this.customerCreated.emit();
      this.customerForm.reset({ personType: 'N', documentType: 'CC' });
    } catch (err: any) {
      this.loading = false;
      const m = err?.error?.message;
      Swal.fire({ customClass: { popup: 'io-swal' }, icon: 'error', title: 'No se pudo crear el cliente', text: (Array.isArray(m) ? m.join(' ') : m) || err?.message || 'Intenta de nuevo.' });
    }
  }
  
  onCancel() {
    this.formCancelled.emit();
  }
}