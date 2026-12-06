import { Routes } from '@angular/router';
import { authGuard } from './auth.guard';
import { DeckEditor } from './deck-editor/deck-editor';
import { Decks } from './decks/decks';
import { JoinMatch } from './join-match/join-match';
import { Lobby } from './lobby/lobby';
import { MatchTable } from './match-table/match-table';
import { NewMatch } from './new-match/new-match';
import { PlayFriend } from './play-friend/play-friend';
import { Rules } from './rules/rules';
import { SignIn } from './sign-in/sign-in';

export const routes: Routes = [
  { path: '', component: Lobby, canActivate: [authGuard] },
  { path: 'new-match', component: NewMatch, canActivate: [authGuard] },
  { path: 'play-friend', component: PlayFriend, canActivate: [authGuard] },
  { path: 'join/:code', component: JoinMatch, canActivate: [authGuard] },
  { path: 'decks', component: Decks, canActivate: [authGuard] },
  // `new` before `:id`: a new deck takes its faction from `?faction=`.
  { path: 'decks/new', component: DeckEditor, canActivate: [authGuard] },
  { path: 'decks/:id', component: DeckEditor, canActivate: [authGuard] },
  { path: 'match', component: MatchTable, canActivate: [authGuard] },
  { path: 'rules', component: Rules, canActivate: [authGuard] },
  { path: 'sign-in', component: SignIn },
  { path: '**', redirectTo: '' },
];
