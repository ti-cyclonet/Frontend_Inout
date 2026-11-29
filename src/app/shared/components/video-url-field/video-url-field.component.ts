import { Component, forwardRef, Input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { parseVideoUrl, ParsedVideo, VIDEO_URL_HELP } from '../../utils/product-video';

/**
 * Campo "Video del producto (enlace)" para los formularios de productos y
 * materiales. Funciona con formControlName y con ngModel. Reconoce el enlace
 * mientras se escribe (YouTube, Vimeo, TikTok o Instagram) y avisa si no es
 * válido; el backend lo vuelve a validar al guardar.
 */
@Component({
  selector: 'app-video-url-field',
  standalone: true,
  imports: [CommonModule],
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => VideoUrlFieldComponent), multi: true }],
  template: `
    <div class="vf">
      <label class="vf-label" [for]="inputId">🎬 Video del producto <small>(opcional)</small></label>
      <div class="vf-row">
        <input [id]="inputId" type="url" class="form-control" inputmode="url" autocomplete="off" maxlength="300"
               [value]="value" [disabled]="disabled" (input)="onInput($any($event.target).value)" (blur)="onTouched()"
               placeholder="https://www.instagram.com/reel/…  ·  https://youtu.be/…">
        <button type="button" class="vf-clear" *ngIf="value && !disabled" (click)="onInput('')" aria-label="Quitar video" title="Quitar video">✕</button>
      </div>
      <p class="vf-ok" *ngIf="parsed as v">
        <img *ngIf="v.thumbnail" [src]="v.thumbnail" alt="" width="64" height="36">
        ✓ Video de {{ v.label }}{{ v.vertical ? ' (vertical)' : '' }}: se verá en el detalle del producto en tu tienda.
      </p>
      <p class="vf-error" *ngIf="value && !parsed" role="alert">{{ help }}</p>
      <p class="vf-help" *ngIf="!value">{{ help }} No se sube el archivo: se muestra desde esa plataforma.</p>
    </div>
  `,
  styles: [`
    .vf { display: flex; flex-direction: column; gap: 0.3rem; margin: 0.6rem 0; }
    .vf-label { font-weight: 600; font-size: 0.85rem; margin: 0; }
    .vf-label small { font-weight: 400; color: #6b7280; }
    .vf-row { display: flex; gap: 0.35rem; align-items: center; }
    .vf-row input { flex: 1; min-width: 0; }
    .vf-clear { border: 1px solid #d1d5db; background: #fff; border-radius: 8px; width: 34px; height: 34px; cursor: pointer; color: #6b7280; }
    .vf-ok { display: flex; align-items: center; gap: 0.5rem; margin: 0; font-size: 0.78rem; color: #166534; }
    .vf-ok img { border-radius: 4px; object-fit: cover; }
    .vf-error { margin: 0; font-size: 0.78rem; color: #b91c1c; font-weight: 600; }
    .vf-help { margin: 0; font-size: 0.75rem; color: #6b7280; }
  `],
})
export class VideoUrlFieldComponent implements ControlValueAccessor {
  @Input() inputId = 'videoUrl';

  value = '';
  disabled = false;
  parsed: ParsedVideo | null = null;
  readonly help = VIDEO_URL_HELP;

  private onChange: (v: string) => void = () => {};
  onTouched: () => void = () => {};

  writeValue(v: unknown): void {
    this.value = String(v ?? '');
    this.parsed = parseVideoUrl(this.value);
  }

  registerOnChange(fn: (v: string) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(disabled: boolean): void {
    this.disabled = disabled;
  }

  onInput(v: string): void {
    this.value = v;
    this.parsed = parseVideoUrl(v);
    this.onChange(v);
  }
}

/** Valor a enviar al backend: el enlace canónico, '' si se quitó (el backend lo guarda como null). */
export function videoUrlPayload(v: unknown): string {
  const text = String(v ?? '').trim();
  return text ? parseVideoUrl(text)?.url ?? text : '';
}
