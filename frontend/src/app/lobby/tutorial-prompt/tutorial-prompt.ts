import { Component, ElementRef, afterNextRender, inject, output, viewChild } from '@angular/core';
import { LanguageService } from '../../i18n/language.service';
import { TutorialProgress } from '../../tutorial/tutorial-progress';
import { TalkingHead } from '../../ui/talking-head/talking-head';

/**
 * The lobby's first-time offer: a modal dialog, opened as soon as it renders, where the mentor
 * offers the tutorial. Skip and Escape mark the tutorial done; Play closes the dialog and emits
 * `play` without marking it (the board marks it once the lesson ends or is left), so a player who
 * never gets that far is offered it again. The lobby decides whether to render it.
 */
@Component({
  imports: [TalkingHead],
  selector: 'app-tutorial-prompt',
  styleUrl: './tutorial-prompt.css',
  templateUrl: './tutorial-prompt.html',
})
export class TutorialPrompt {
  private readonly progress = inject(TutorialProgress);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  readonly play = output<void>();

  protected readonly texts = inject(LanguageService).texts;

  constructor() {
    afterNextRender(() => this.dialog().nativeElement.showModal());
  }

  protected onPlay(): void {
    this.dialog().nativeElement.close();
    this.play.emit();
  }

  protected skip(): void {
    this.progress.markDone();
    this.dialog().nativeElement.close();
  }

  /** Escape: the browser closes the dialog itself after this event. */
  protected onCancel(): void {
    this.progress.markDone();
  }
}
