import { Component, input } from '@angular/core';

export type TalkingHeadPlacement = 'dialog' | 'board';

/**
 * The tutorial mentor: a portrait plus a speech bubble with an optional heading, the projected text
 * and the projected actions (elements marked `talkingHeadActions`). `dialog` is the lobby prompt's
 * large look; `board` is the compact look at the table's edge, where the text is announced politely
 * (`role="status"`) as the steps change.
 */
@Component({
  selector: 'app-talking-head',
  styleUrl: './talking-head.css',
  templateUrl: './talking-head.html',
  host: { '[class]': 'placement()' },
})
export class TalkingHead {
  readonly heading = input<string>();
  readonly placement = input.required<TalkingHeadPlacement>();
}
