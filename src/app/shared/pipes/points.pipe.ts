import { Pipe, PipeTransform } from '@angular/core';

/** Número entero con separador de miles colombiano (1.234). */
@Pipe({ name: 'pts', standalone: true })
export class PointsPipe implements PipeTransform {
  transform(value: number | string | null | undefined): string {
    return Math.round(Number(value) || 0).toLocaleString('es-CO');
  }
}
