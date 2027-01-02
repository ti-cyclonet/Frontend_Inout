import { Injectable, PLATFORM_ID, Inject } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { isPlatformBrowser } from '@angular/common';
import { Observable, from, throwError, of } from 'rxjs';
import { switchMap, tap, catchError, map } from 'rxjs/operators';
import { environment } from '../../../../environments/environment';

/**
 * Integración InOut → Shotra.
 *
 * InOut es un canal de captación de demanda para el marketplace de Shotra: el
 * comerciante publica solicitudes de "entrega a domicilio" y gestiona las
 * ofertas (propuestas) de los domiciliarios, todo desde InOut.
 *
 * Autenticación: el comerciante ya tiene el rol `userShotra` (bonus CycloNet al
 * firmar su contrato de InOut). Pero su token de InOut no sirve en Shotra, así
 * que aquí se obtiene un token Shotra vía `POST {authorizaUrl}/switch-app`
 * (usa la sesión InOut vigente, sin pedir contraseña) y se cachea en memoria +
 * sessionStorage. Las llamadas a Shotra adjuntan ESE token explícitamente; el
 * AuthInterceptor de InOut omite estas URLs.
 */
@Injectable({ providedIn: 'root' })
export class ShotraService {
  private readonly shotraApi = environment.shotra.apiUrl;
  // Base de Authoriza normalizada: authorizaUrl puede venir como
  // '.../api' (dev) o '.../api/auth' (prod). Quitamos un '/auth' final si existe
  // y siempre construimos '.../auth/switch-app', para que funcione en ambos.
  private readonly switchAppUrl = `${environment.auth.authorizaUrl.replace(/\/auth\/?$/, '')}/auth/switch-app`;
  private static readonly TOKEN_KEY = 'shotra_auth_token';

  private token: string | null = null;

  constructor(
    private http: HttpClient,
    @Inject(PLATFORM_ID) private platformId: Object,
  ) {
    if (isPlatformBrowser(this.platformId)) {
      this.token = sessionStorage.getItem(ShotraService.TOKEN_KEY);
    }
  }

  // ─── Token ─────────────────────────────────────────────────────────────────

  /** Devuelve el token Shotra cacheado o lo obtiene vía switch-app. */
  private ensureToken(forceRefresh = false): Observable<string> {
    if (this.token && !forceRefresh) {
      return of(this.token);
    }
    // switch-app usa el token de InOut (lo inyecta el AuthInterceptor porque la
    // URL es de Authoriza, no de Shotra).
    return this.http
      .post<{ access_token: string }>(this.switchAppUrl, { applicationName: 'Shotra' })
      .pipe(
        switchMap((res) => {
          const t = res?.access_token;
          if (!t) return throwError(() => new Error('No se recibió token de Shotra'));
          this.token = t;
          if (isPlatformBrowser(this.platformId)) {
            sessionStorage.setItem(ShotraService.TOKEN_KEY, t);
          }
          return of(t);
        }),
      );
  }

  private authHeaders(token: string): HttpHeaders {
    return new HttpHeaders({ Authorization: `Bearer ${token}` });
  }

  /**
   * Ejecuta una petición autenticada a Shotra. Si responde 401 (token expirado),
   * refresca el token una vez vía switch-app y reintenta.
   */
  private request<T>(fn: (token: string) => Observable<T>): Observable<T> {
    return this.ensureToken().pipe(
      switchMap((token) => fn(token)),
      catchError((err) => {
        if (err?.status === 401) {
          // Token vencido/inválido: refrescar y reintentar una vez.
          return this.ensureToken(true).pipe(switchMap((token) => fn(token)));
        }
        return throwError(() => err);
      }),
    );
  }

  // ─── Perfil ──────────────────────────────────────────────────────────────

  /**
   * Garantiza que el comerciante tenga perfil en Shotra (findOrCreate). Debe
   * llamarse antes de crear la primera solicitud. Idempotente.
   */
  ensureProfile(): Observable<any> {
    return this.request((token) =>
      this.http.get<any>(`${this.shotraApi}/profiles/me`, { headers: this.authHeaders(token) }),
    );
  }

  // ─── Categorías ────────────────────────────────────────────────────────────

  /** Categoría padre "Delivery" con sus subcategorías (hijos). */
  getDeliveryCategory(): Observable<ShotraCategory> {
    return this.request((token) =>
      this.http.get<ShotraCategory>(`${this.shotraApi}/categories/delivery`, {
        headers: this.authHeaders(token),
      }),
    );
  }

  // ─── Solicitudes ─────────────────────────────────────────────────────────

  /** Publica una solicitud de servicio (entrega a domicilio). */
  createRequest(dto: CreateShotraRequest): Observable<ShotraRequest> {
    return this.request((token) =>
      this.http.post<ShotraRequest>(`${this.shotraApi}/requests`, dto, {
        headers: this.authHeaders(token),
      }),
    );
  }

  /**
   * Cuántos domiciliarios publicaron una ruta que pasa por la recogida y la
   * entrega a una hora compatible. Shotra solo devuelve el conteo, nunca las
   * rutas. Es una pista: si falla, se devuelve 0 y no se muestra nada.
   */
  getRouteCoverage(q: ShotraCoverageQuery): Observable<{ count: number }> {
    const params: Record<string, string> = {
      pickLat: String(q.pickLat),
      pickLng: String(q.pickLng),
      dropLat: String(q.dropLat),
      dropLng: String(q.dropLng),
    };
    if (q.categoryId) params['categoryId'] = q.categoryId;
    if (q.at) params['at'] = q.at;
    if (q.urgent) params['urgent'] = 'true';
    if (q.packageSize) params['packageSize'] = q.packageSize;
    return this.request((token) =>
      this.http.get<{ count: number }>(`${this.shotraApi}/routes/coverage`, {
        headers: this.authHeaders(token),
        params,
      }),
    ).pipe(catchError(() => of({ count: 0 })));
  }

  /** Mis solicitudes (como solicitante). */
  getMyRequests(): Observable<ShotraRequest[]> {
    return this.request((token) =>
      this.http.get<ShotraRequest[]>(`${this.shotraApi}/requests/mine`, {
        headers: this.authHeaders(token),
      }),
    );
  }

  /** Detalle de una solicitud, incluyendo sus propuestas (ofertas). */
  getRequest(requestId: string): Observable<ShotraRequestDetail> {
    return this.request((token) =>
      this.http.get<ShotraRequestDetail>(`${this.shotraApi}/requests/${requestId}`, {
        headers: this.authHeaders(token),
      }),
    );
  }

  /** Volver a publicar una solicitud vencida (nueva fecha si la anterior ya pasó). */
  republishRequest(requestId: string, scheduledAt?: string): Observable<any> {
    return this.request((token) =>
      this.http.patch<any>(
        `${this.shotraApi}/requests/${requestId}/republish`,
        scheduledAt ? { scheduledAt } : {},
        { headers: this.authHeaders(token) },
      ),
    );
  }

  /** Cancelar una solicitud. */
  cancelRequest(requestId: string): Observable<any> {
    return this.request((token) =>
      this.http.patch<any>(
        `${this.shotraApi}/requests/${requestId}/cancel`,
        {},
        { headers: this.authHeaders(token) },
      ),
    );
  }

  // ─── Preguntas antes de ofertar ────────────────────────────────────────────

  /** Preguntas de los domiciliarios. Es un complemento: si falla, no se muestra nada. */
  getQuestions(requestId: string): Observable<ShotraQuestion[]> {
    return this.request((token) =>
      this.http.get<{ questions: ShotraQuestion[] }>(`${this.shotraApi}/requests/${requestId}/questions`, {
        headers: this.authHeaders(token),
      }),
    ).pipe(map((r) => r.questions), catchError(() => of([])));
  }

  /** Responder una pregunta: la ven todos los domiciliarios y no se edita. */
  answerQuestion(requestId: string, questionId: string, answer: string): Observable<ShotraQuestion[]> {
    return this.request((token) =>
      this.http.patch<{ questions: ShotraQuestion[] }>(
        `${this.shotraApi}/requests/${requestId}/questions/${questionId}`,
        { answer },
        { headers: this.authHeaders(token) },
      ),
    ).pipe(map((r) => r.questions));
  }

  // ─── Propuestas / Ofertas ──────────────────────────────────────────────────

  /** Aceptar una propuesta (genera contrato en Shotra). */
  acceptProposal(proposalId: string): Observable<any> {
    return this.request((token) =>
      this.http.patch<any>(
        `${this.shotraApi}/proposals/${proposalId}/accept`,
        {},
        { headers: this.authHeaders(token) },
      ),
    );
  }

  /** Rechazar una propuesta. */
  rejectProposal(proposalId: string): Observable<any> {
    return this.request((token) =>
      this.http.patch<any>(
        `${this.shotraApi}/proposals/${proposalId}/reject`,
        {},
        { headers: this.authHeaders(token) },
      ),
    );
  }

  // ─── Contrato ──────────────────────────────────────────────────────────────

  /** Detalle del contrato (estado, firmas, pago). */
  getContract(contractId: string): Observable<ShotraContract> {
    return this.request((token) =>
      this.http.get<ShotraContract>(`${this.shotraApi}/contracts/${contractId}`, {
        headers: this.authHeaders(token),
      }),
    );
  }

  /** Firmar el contrato como solicitante (respaldo; normalmente ya firma al aceptar). */
  signContract(contractId: string): Observable<any> {
    return this.request((token) =>
      this.http.patch<any>(
        `${this.shotraApi}/contracts/${contractId}/sign`,
        {},
        { headers: this.authHeaders(token) },
      ),
    );
  }

  /**
   * Confirmar recepción del servicio + declarar el pago (cierra el trabajo).
   * Es la acción del solicitante: "recibí a satisfacción y le pagué".
   */
  confirmReceipt(contractId: string, dto: ConfirmReceiptPayload): Observable<any> {
    return this.request((token) =>
      this.http.patch<any>(`${this.shotraApi}/contracts/${contractId}/confirm`, dto, {
        headers: this.authHeaders(token),
      }),
    );
  }

  /**
   * Sube un comprobante de pago (imagen o PDF) a Shotra (Cloudinary) y devuelve
   * la URL segura para adjuntarla como voucherUrl en confirmReceipt.
   */
  uploadVoucher(file: File): Observable<{ url: string }> {
    const fd = new FormData();
    fd.append('file', file);
    return this.request((token) =>
      this.http.post<{ url: string }>(`${this.shotraApi}/uploads/voucher`, fd, {
        headers: this.authHeaders(token), // no fijar Content-Type: el navegador pone el boundary
      }),
    );
  }

  // ─── Seguridad ─────────────────────────────────────────────────────────────

  /** Reportar a una persona ante soporte de Shotra (y bloquearla si `block`). */
  reportPerson(dto: { profileId: string; reason: string; description: string; block: boolean; requestId?: string; contractId?: string }): Observable<unknown> {
    return this.request((token) => this.http.post(`${this.shotraApi}/safety/reports`, dto, { headers: this.authHeaders(token) }));
  }

  /** Bloquear: dejan de cruzarse en solicitudes y ofertas. */
  blockPerson(profileId: string): Observable<unknown> {
    return this.request((token) => this.http.post(`${this.shotraApi}/safety/blocks/${profileId}`, {}, { headers: this.authHeaders(token) }));
  }

  // ─── Evaluación ────────────────────────────────────────────────────────────

  /** Calificar al domiciliario tras un trabajo completado (1–5 + criterios). */
  rateContract(dto: CreateRatingPayload): Observable<any> {
    return this.request((token) =>
      this.http.post<any>(`${this.shotraApi}/ratings`, dto, {
        headers: this.authHeaders(token),
      }),
    );
  }

  // ─── Chat ──────────────────────────────────────────────────────────────────
  // Solo se habilita una vez la propuesta fue aceptada y AMBAS partes firmaron
  // el contrato (requesterSignedAt + providerSignedAt); el backend valida esto
  // igual, esta capa solo refleja esa regla en la UI.

  /**
   * Mis notificaciones de Shotra (nueva oferta, contrato firmado, evaluación,
   * mensaje de chat, etc.) — la misma fuente que usa el badge del ícono en la
   * app móvil de Shotra. `unread` es el total pendiente para el badge del FAB.
   */
  getNotifications(): Observable<{ items: ShotraNotification[]; unread: number }> {
    return this.request((token) =>
      this.http.get<{ items: ShotraNotification[]; unread: number }>(`${this.shotraApi}/notifications`, {
        headers: this.authHeaders(token),
      }),
    );
  }

  /** Marca una notificación como leída. */
  markNotificationRead(id: string): Observable<any> {
    return this.request((token) =>
      this.http.patch<any>(`${this.shotraApi}/notifications/${id}/read`, {}, { headers: this.authHeaders(token) }),
    );
  }

  /** Marca todas mis notificaciones como leídas. */
  markAllNotificationsRead(): Observable<any> {
    return this.request((token) =>
      this.http.patch<any>(`${this.shotraApi}/notifications/read-all`, {}, { headers: this.authHeaders(token) }),
    );
  }

  /** Vacía (borra) todas mis notificaciones. */
  clearAllNotifications(): Observable<any> {
    return this.request((token) =>
      this.http.delete<any>(`${this.shotraApi}/notifications`, { headers: this.authHeaders(token) }),
    );
  }

  /** Mis conversaciones activas (una por solicitud con contrato firmado por ambas partes). */
  getConversations(): Observable<ShotraConversation[]> {
    return this.request((token) =>
      this.http.get<ShotraConversation[]>(`${this.shotraApi}/messaging/conversations`, {
        headers: this.authHeaders(token),
      }),
    );
  }

  /** Mensajes de la conversación de una solicitud. */
  getMessages(requestId: string): Observable<ShotraMessage[]> {
    return this.request((token) =>
      this.http.get<ShotraMessage[]>(`${this.shotraApi}/messaging/${requestId}`, {
        headers: this.authHeaders(token),
      }),
    );
  }

  /**
   * Chat completo con el domiciliario de esta solicitud: incluye los servicios
   * anteriores con la misma persona. Si el trabajo terminó es de solo lectura
   * (canSend = false) y se habilita de nuevo si vuelven a tener un servicio.
   */
  getThread(requestId: string): Observable<ShotraThread> {
    return this.request((token) =>
      this.http.get<ShotraThread>(`${this.shotraApi}/messaging/${requestId}/thread`, {
        headers: this.authHeaders(token),
      }),
    );
  }

  /** Envía un mensaje en el contexto de una solicitud. */
  sendMessage(requestId: string, content: string): Observable<ShotraMessage> {
    return this.request((token) =>
      this.http.post<ShotraMessage>(
        `${this.shotraApi}/messaging`,
        { requestId, content, type: 'TEXT' },
        { headers: this.authHeaders(token) },
      ),
    );
  }
}

// ─── Tipos ─────────────────────────────────────────────────────────────────

export interface ShotraCategory {
  id: string;
  name: string;
  slug: string;
  icon?: string;
  description?: string;
  // Si la categoría implica trayecto (origen → destino, ej. domicilios).
  requiresRoute?: boolean;
  children?: ShotraCategory[];
}

export interface CreateShotraRequest {
  categoryId: string;
  title: string;
  description: string;
  budgetMin?: number;
  budgetMax?: number;
  latitude?: number;
  longitude?: number;
  address?: string;
  // Origen del trayecto (recogida). Solo aplica a categorías con requiresRoute.
  originLatitude?: number;
  originLongitude?: number;
  originAddress?: string;
  // Tamaño del paquete: se cruza con lo que acepta llevar cada domiciliario
  // que publicó una ruta ("pedidos en ruta"). Sin valor = pequeño.
  packageSize?: ShotraPackageSize;
  isRemote?: boolean;
  scheduledAt?: string;
  isUrgent?: boolean;
}

export type ShotraPackageSize = 'SMALL' | 'MEDIUM' | 'LARGE';

/** Consulta de cobertura: cuántos domiciliarios pasan por la recogida y la entrega. */
export interface ShotraCoverageQuery {
  pickLat: number;
  pickLng: number;
  dropLat: number;
  dropLng: number;
  categoryId?: string;
  at?: string;
  urgent?: boolean;
  packageSize?: ShotraPackageSize;
}

export interface ShotraRequest {
  id: string;
  title: string;
  description: string;
  status: string;
  address?: string;
  budgetMin?: number;
  budgetMax?: number;
  isUrgent?: boolean;
  scheduledAt?: string;
  createdAt: string;
  category?: ShotraCategory;
  _count?: { proposals: number };
  /** Preguntas de domiciliarios sin responder. */
  pendingQuestions?: number;
  /** Hasta cuándo recibe ofertas (Shotra vence las publicaciones sin ofertas). */
  closesAt?: string | null;
  /** Ya venció aunque Shotra aún no la haya archivado (lo hace cada 10 min). */
  expiredNow?: boolean;
  // Contrato asociado (si ya se aceptó una oferta). Su estado refleja el ciclo
  // real y puede ir por delante de `status`.
  contract?: { id: string; code: string; status: string };
}

export interface ShotraQuestion {
  id: string;
  question: string;
  answer: string | null;
  askerName?: string;
  askerId?: string;
}

export interface ShotraProposal {
  id: string;
  price: number;
  currency: string;
  description: string;
  estimatedTime?: string;
  status: string;
  createdAt: string;
  provider?: {
    id: string;
    displayName: string;
    avatarUrl?: string;
    averageRating?: number;
    completedJobs?: number;
    /** Fecha en que soporte de Shotra verificó su identidad (insignia) */
    identityVerifiedAt?: string | null;
  };
  // Hasta 3 fotos que el domiciliario eligió mostrar en esta oferta puntual.
  images?: { id: string; imageUrl: string; title: string }[];
  // La oferta salió de una ruta que el domiciliario ya iba a hacer ("En ruta").
  viaRoute?: boolean;
}

export interface ShotraRequestDetail extends ShotraRequest {
  proposals: ShotraProposal[];
  contract?: { id: string; code: string; status: string };
}

export type ShotraPaymentMethod = 'CASH' | 'TRANSFER' | 'NEQUI' | 'DAVIPLATA' | 'PSE' | 'OTHER';

export interface ConfirmReceiptPayload {
  method: ShotraPaymentMethod;
  amount?: number;
  note?: string;
  voucherUrl?: string;
}

export interface ShotraRating {
  id: string;
  authorId: string;
  targetId: string;
  score: number;
  comment?: string | null;
}

export interface ShotraContract {
  id: string;
  code: string;
  status: string; // PENDING | SIGNED | IN_PROGRESS | PENDING_CONFIRMATION | COMPLETED | EVALUATED | DISPUTED | CANCELLED
  agreedPrice: number;
  currency?: string;
  requestId?: string;
  requesterId?: string;
  providerId?: string;
  requesterSignedAt?: string | null;
  providerSignedAt?: string | null;
  providerCompletedAt?: string | null;
  requesterConfirmedAt?: string | null;
  completedAt?: string | null;
  /** Lo que dejó el domiciliario al marcar la entrega */
  deliveryPhotos?: { id: string; url: string; createdAt: string }[];
  deliveryNote?: string | null;
  ratings?: ShotraRating[];
}

export interface ShotraNotification {
  id: string;
  type: string; // NEW_PROPOSAL | PROPOSAL_ACCEPTED | PROPOSAL_REJECTED | CONTRACT_SIGNED | CONTRACT_COMPLETED | NEW_RATING | NEW_MESSAGE
  title: string;
  body: string;
  entityType?: string;
  entityId?: string;
  read: boolean;
  createdAt: string;
}

export interface ShotraConversation {
  requestId: string;
  lastMessage: ShotraMessage;
  unreadCount: number;
  closed: boolean;
}

export interface ShotraMessage {
  id: string;
  requestId: string;
  senderId: string;
  content: string;
  type: string;
  createdAt: string;
  readAt?: string | null;
  sender?: { id?: string; displayName?: string; avatarUrl?: string };
}

export interface CreateRatingPayload {
  contractId: string;
  score: number;
  comment?: string;
  /** Criterios del domiciliario (ofertante), 1-5 — ver ratings de Shotra. */
  quality?: number;
  punctuality?: number;
  communication?: number;
  priceFairness?: number;
  /** ¿Lo volverías a contratar? */
  wouldRepeat?: boolean;
}

/** Chat con una persona: todos los servicios entre los dos (Shotra: GET /messaging/:requestId/thread). */
export interface ShotraThread {
  otherParty: { id: string; displayName: string; avatarUrl?: string } | null;
  /** Hay un servicio en curso con esa persona: se puede escribir. */
  canSend: boolean;
  activeRequestId: string | null;
  requests: { id: string; title: string; status: string | null }[];
  messages: ShotraMessage[];
}
