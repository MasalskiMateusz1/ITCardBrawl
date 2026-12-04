import { Component, computed, input } from '@angular/core';

export type NoticeKind = 'danger' | 'warning' | 'info';

/**
 * A message box tinted by kind (Login.dc.html:59-64): an icon plus the projected text. Danger and
 * warning interrupt (`role="alert"`), info is polite (`role="status"`).
 */
@Component({
  selector: 'app-notice',
  styleUrl: './notice.css',
  templateUrl: './notice.html',
  host: { '[class]': 'kind()', '[attr.role]': 'role()' },
})
export class Notice {
  readonly kind = input<NoticeKind>('info');

  protected readonly role = computed(() => (this.kind() === 'info' ? 'status' : 'alert'));
}
