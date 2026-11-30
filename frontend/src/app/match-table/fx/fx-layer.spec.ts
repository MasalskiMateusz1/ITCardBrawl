import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FxLayer, FxSprite } from './fx-layer';
import { arcPath } from './geometry';

@Component({
  imports: [FxLayer],
  template: `<app-fx-layer [sprites]="sprites()" />`,
})
class Host {
  readonly sprites = signal<FxSprite[]>([]);
}

describe('FxLayer', () => {
  async function render(sprites: FxSprite[]): Promise<ComponentFixture<Host>> {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.sprites.set(sprites);
    await fixture.whenStable();
    return fixture;
  }

  function layer(fixture: ComponentFixture<Host>): HTMLElement {
    return (fixture.nativeElement as HTMLElement).querySelector('app-fx-layer')!;
  }

  it('is hidden from assistive tech and draws nothing without sprites', async () => {
    const fixture = await render([]);

    expect(layer(fixture).getAttribute('aria-hidden')).toBe('true');
    expect(layer(fixture).querySelectorAll('.sprite').length).toBe(0);
  });

  it('draws an arc sprite along the arc between its ends', async () => {
    const from = { x: 10, y: 300 };
    const to = { x: 410, y: 100 };
    const fixture = await render([{ key: 'a', kind: 'arc', from, to }]);

    const paths = layer(fixture).querySelectorAll('path.arc');
    expect(paths.length).toBe(1);
    expect(paths[0].getAttribute('d')).toBe(arcPath(from, to));
  });
});
