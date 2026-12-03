import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { LanguageService } from '../../i18n/language.service';
import { BoardOverlay } from '../board-overlay/board-overlay';

/**
 * The resign button at the foot of the opponent's column, with its confirm step: an overlay that
 * names what resigning does, with the resign and keep-playing buttons (Escape keeps playing too; the
 * overlay has no close button of its own, and focus goes back to the button). Confirming emits `resigned`; the table
 * sends the move.
 */
@Component({
  imports: [BoardOverlay],
  selector: 'app-resign',
  styleUrl: './resign.css',
  templateUrl: './resign.html',
})
export class Resign {
  private readonly injector = inject(Injector);

  /** A move is in flight: resigning waits for it. */
  readonly disabled = input(false);

  readonly resigned = output<void>();

  protected readonly texts = inject(LanguageService).texts;
  protected readonly confirming = signal(false);
  private readonly opener = viewChild.required<ElementRef<HTMLButtonElement>>('opener');

  protected ask(): void {
    this.confirming.set(true);
  }

  protected confirm(): void {
    this.confirming.set(false);
    this.resigned.emit();
  }

  /** Closes the confirm step without resigning; focus goes back to the resign button. */
  protected keepPlaying(): void {
    this.confirming.set(false);
    afterNextRender(() => this.opener().nativeElement.focus(), { injector: this.injector });
  }
}
