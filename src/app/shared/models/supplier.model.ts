export interface Supplier {
  id: string;
  /** Código del negocio: ABC-S-00001. */
  code?: string;
  name: string;
  contactName: string;
  address: string;
  documentType: string;
  documentNumber: string;
  contactEmail: string;
  contactPhone: string;
  status: 'active' | 'inactive';
  /** Días de plazo para pagarle (0 = de contado). */
  paymentTermDays?: number;
  city?: string | null;
  notes?: string | null;
  /** No está obligado a facturar: sus compras llevan documento soporte. */
  requiresSupportDoc?: boolean;
  /** Retenciones que se le practican por defecto. */
  withholdingConceptIds?: string[];
}
