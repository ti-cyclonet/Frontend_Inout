import { Pipe, PipeTransform } from '@angular/core';
import { shortUnit } from '../utils/unit-conversion.util';

/** Unidad guardada (código: units, pcs…) → como se muestra (und, pza…). Solo para mostrar. */
@Pipe({ name: 'unitShort', standalone: true })
export class UnitShortPipe implements PipeTransform {
  transform(unit?: string | null): string {
    return shortUnit(unit);
  }
}
