import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { LanguageSwitch } from '../i18n/language-switch';
import { LanguageService } from '../i18n/language.service';
import { BrandMark } from '../ui/brand-mark/brand-mark';
import { Notice, NoticeKind } from '../ui/notice/notice';

type SignInMessage = 'loginFailed' | 'serverUnavailable' | 'loggedOut';

/** Each message's tint and urgency: failures interrupt, the sign-out confirmation is polite. */
const NOTICE_KIND: Record<SignInMessage, NoticeKind> = {
  loginFailed: 'danger',
  serverUnavailable: 'warning',
  loggedOut: 'info',
};

@Component({
  imports: [BrandMark, LanguageSwitch, Notice],
  selector: 'app-sign-in',
  styleUrl: './sign-in.css',
  templateUrl: './sign-in.html',
})
export class SignIn {
  private readonly queryParamMap = toSignal(inject(ActivatedRoute).queryParamMap);

  protected readonly texts = inject(LanguageService).texts;

  private readonly messageKey = computed<SignInMessage | null>(() => {
    const params = this.queryParamMap();
    if (params?.has('error')) {
      return 'loginFailed';
    }
    if (params?.has('unavailable')) {
      return 'serverUnavailable';
    }
    if (params?.has('logout')) {
      return 'loggedOut';
    }
    return null;
  });

  protected readonly notice = computed(() => {
    const key = this.messageKey();
    return key === null ? null : { kind: NOTICE_KIND[key], text: this.texts().signIn[key] };
  });
}
