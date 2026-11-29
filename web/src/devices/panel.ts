import type { DeviceMap, Snapshot } from '../core';
import { bitsHighFirst, describeBits, describeDisplay, hex16, mapNote, toggleBit } from './view';

export interface DevicesElements {
  readonly section: HTMLElement;
  readonly map: HTMLElement;
  readonly leds: HTMLElement;
  readonly ledsValue: HTMLElement;
  readonly switches: HTMLElement;
  readonly switchesValue: HTMLElement;
  readonly display: HTMLCanvasElement;
  readonly displayCaption: HTMLElement;
}

// Devuelve `false` si el núcleo rechazó el cambio (ya se ha avisado del error).
export type SetSwitches = (switches: number) => boolean;

// LEDs, interruptores y pantalla (ADR 0005). Los interruptores se pueden mover siempre, con o
// sin programa; la pantalla solo se pide al núcleo con el panel a la vista, como la caché.
export class DevicesPanel {
  readonly #ui: DevicesElements;
  readonly #map: DeviceMap;
  readonly #leds: HTMLElement[] = [];
  readonly #switches: HTMLButtonElement[] = [];
  readonly #context: CanvasRenderingContext2D | null;
  readonly #setSwitches: SetSwitches;
  #switchValue = 0;
  #visible = false;
  #lastDisplay: (() => Uint8Array) | null = null;

  constructor(elements: DevicesElements, map: DeviceMap, setSwitches: SetSwitches) {
    this.#ui = elements;
    this.#map = map;
    this.#setSwitches = setSwitches;
    this.#buildMap();
    this.#buildBits();
    elements.display.width = map.display_width;
    elements.display.height = map.display_height;
    this.#context = elements.display.getContext('2d');
    // La descripción tiene que estar desde el principio, aunque el panel aún no se haya visto.
    const description = describeDisplay(map, null);
    elements.display.setAttribute('aria-label', description);
    elements.displayCaption.textContent = description;
    const observer = new IntersectionObserver((entries) => {
      const visible = entries.some((entry) => entry.isIntersecting);
      const appeared = visible && !this.#visible;
      this.#visible = visible;
      if (appeared) {
        this.#paintDisplay(this.#lastDisplay);
      }
    });
    observer.observe(elements.section);
  }

  // `display` es `null` sin programa cargado.
  render(snapshot: Snapshot | null, display: (() => Uint8Array) | null): void {
    const leds = snapshot?.devices.leds ?? 0;
    // La sesión manda: tras un paso atrás o un reinicio, lo que diga la instantánea.
    this.#switchValue = snapshot?.devices.switches ?? this.#switchValue;
    this.#paintBits(this.#leds, leds, 'data-on');
    this.#ui.ledsValue.textContent = hex16(leds);
    this.#ui.leds.setAttribute('aria-label', describeBits('LEDs', leds, this.#map.led_count));
    this.#paintSwitches();
    this.#lastDisplay = display;
    if (this.#visible) {
      this.#paintDisplay(display);
    }
  }

  #buildMap(): void {
    const list = document.createElement('ul');
    list.className = 'devices-map';
    for (const line of mapNote(this.#map)) {
      const item = document.createElement('li');
      item.textContent = line;
      list.append(item);
    }
    this.#ui.map.replaceChildren(list);
  }

  #buildBits(): void {
    for (const bit of bitsHighFirst(0, this.#map.led_count)) {
      const cell = document.createElement('span');
      cell.className = 'device-cell';
      const led = document.createElement('span');
      led.className = 'led';
      led.dataset.on = 'false';
      cell.append(led, index(bit.index));
      this.#leds.push(led);
      this.#ui.leds.append(cell);
    }
    for (const bit of bitsHighFirst(0, this.#map.switch_count)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'device-cell switch';
      button.setAttribute('aria-label', `Interruptor ${String(bit.index)}`);
      button.setAttribute('aria-pressed', 'false');
      const lever = document.createElement('span');
      lever.className = 'switch-lever';
      lever.setAttribute('aria-hidden', 'true');
      button.append(lever, index(bit.index));
      button.addEventListener('click', () => {
        this.#toggle(bit.index);
      });
      this.#switches.push(button);
      this.#ui.switches.append(button);
    }
  }

  #toggle(bit: number): void {
    const next = toggleBit(this.#switchValue, bit);
    if (this.#setSwitches(next)) {
      this.#switchValue = next;
      this.#paintSwitches();
    }
  }

  #paintSwitches(): void {
    const value = this.#switchValue;
    this.#paintBits(this.#switches, value, 'aria-pressed');
    this.#ui.switchesValue.textContent = hex16(value);
    this.#ui.switches.setAttribute(
      'aria-label',
      describeBits('Interruptores', value, this.#map.switch_count),
    );
  }

  // Los elementos van del bit alto al bajo, igual que `bitsHighFirst`.
  #paintBits(elements: readonly HTMLElement[], value: number, attribute: string): void {
    const bits = bitsHighFirst(value, elements.length);
    elements.forEach((element, position) => {
      const on = String(bits[position]?.on ?? false);
      if (element.getAttribute(attribute) !== on) {
        element.setAttribute(attribute, on);
      }
    });
  }

  #paintDisplay(source: (() => Uint8Array) | null): void {
    const map = this.#map;
    let rgba: Uint8Array | null = null;
    if (source !== null) {
      rgba = source();
    }
    const context = this.#context;
    if (context !== null) {
      const pixels = new Uint8ClampedArray(map.display_width * map.display_height * 4);
      if (rgba !== null && rgba.length === pixels.length) {
        pixels.set(rgba);
      } else {
        for (let alpha = 3; alpha < pixels.length; alpha += 4) {
          pixels[alpha] = 255;
        }
      }
      context.putImageData(new ImageData(pixels, map.display_width, map.display_height), 0, 0);
    }
    const description = describeDisplay(map, rgba);
    this.#ui.display.setAttribute('aria-label', description);
    this.#ui.displayCaption.textContent = description;
  }
}

function index(value: number): HTMLElement {
  const label = document.createElement('span');
  label.className = 'device-index';
  label.setAttribute('aria-hidden', 'true');
  label.textContent = String(value);
  return label;
}
