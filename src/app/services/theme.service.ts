import { DOCUMENT, isPlatformBrowser } from '@angular/common'
import { effect, inject, Injectable, PLATFORM_ID, signal } from '@angular/core'

export type Theme = 'light' | 'dark'

/** Sigue la preferencia del sistema hasta que la persona elige un modo. */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  // Clave nueva: la anterior guardaba "light" aunque nadie lo hubiera elegido.
  private readonly storageKey = 'tema-elegido'
  private readonly document = inject(DOCUMENT)
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID))
  readonly theme = signal<Theme>('light')

  constructor() {
    if (!this.isBrowser) return

    const media = window.matchMedia?.('(prefers-color-scheme: dark)')
    this.theme.set(this.stored() ?? (media?.matches ? 'dark' : 'light'))
    media?.addEventListener('change', (event) => {
      if (!this.stored()) this.theme.set(event.matches ? 'dark' : 'light')
    })

    effect(() => {
      const dark = this.theme() === 'dark'
      this.document.documentElement.classList.toggle('dark', dark)
      this.document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute('content', dark ? '#1d2226' : '#e9ebec')
    })
  }

  toggle(): void {
    const next = this.theme() === 'light' ? 'dark' : 'light'
    this.theme.set(next)
    try {
      localStorage.setItem(this.storageKey, next)
    } catch {}
  }

  private stored(): Theme | null {
    try {
      const value = localStorage.getItem(this.storageKey)
      if (value === 'dark' || value === 'light') return value
      return localStorage.getItem('theme') === 'dark' ? 'dark' : null
    } catch {
      return null
    }
  }
}
