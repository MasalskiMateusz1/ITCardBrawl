import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';

/** The app shell: only the router outlet. Every screen owns its header and the full viewport. */
@Component({
  imports: [RouterOutlet],
  selector: 'app-root',
  templateUrl: './app.html',
})
export class App {}
