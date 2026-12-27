import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core'
import { environment } from '../../../environments/environment'
import { Farmacia } from '../../models/farmacia'
import { FarmaciasService } from '../../services/farmacias.service'
import { GoogleMapsLoaderService } from '../../services/google-maps-loader.service'
import { ThemeService } from '../../services/theme.service'

// Pin con la punta en el origen, para la farmacia principal.
const PIN = 'M0 0C-2-7-10-12-10-20a10 10 0 1 1 20 0C10-12 2-7 0 0z'
const CENTRO = { lat: -38.7365, lng: -72.6 }

/** Se carga solo al acercarse a la pantalla. Si falla, el resto de la página no se entera. */
@Component({
  selector: 'app-mapa',
  template: `
    <div #lienzo class="mapa__lienzo" [hidden]="rechazado()"></div>
    @if (rechazado()) {
      <p class="mapa__aviso">El mapa no está disponible.{{ ayuda() }}</p>
    } @else if (estado() === 'error') {
      <div class="mapa__aviso">
        <p>El mapa no cargó.{{ ayuda() }}</p>
        <button type="button" class="btn btn--linea" (click)="iniciar()">Reintentar mapa</button>
      </div>
    } @else if (estado() === 'cargando') {
      <p class="mapa__aviso">Cargando mapa</p>
    } @else if (sinUbicar()) {
      <p class="mapa__pie">
        {{ sinUbicar() === 1 ? 'Una farmacia no aparece' : sinUbicar() + ' farmacias no aparecen' }} en el mapa: no
        encontramos su dirección exacta.
      </p>
    }
  `,
  host: { class: 'mapa' },
})
export class MapaComponent {
  readonly farmacias = input.required<Farmacia[]>()
  readonly principalId = input<string>()
  protected readonly ayuda = computed(() =>
    this.farmacias().length ? ' “Cómo llegar” sigue funcionando.' : ''
  )
  protected readonly estado = signal<'espera' | 'cargando' | 'listo' | 'error'>('espera')

  protected readonly sinUbicar = signal(0)

  private readonly loader = inject(GoogleMapsLoaderService)
  protected readonly rechazado = this.loader.rechazado
  private readonly service = inject(FarmaciasService)
  private readonly theme = inject(ThemeService).theme
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef)
  private readonly lienzo = viewChild.required<ElementRef<HTMLElement>>('lienzo')
  private map: any
  private mapTheme = ''
  private info: any
  private markers: any[] = []
  private dibujo = 0
  private contenido = ''

  constructor() {
    const destroyRef = inject(DestroyRef)

    afterNextRender(() => {
      const observer = new IntersectionObserver(
        (entries) => {
          if (!entries.some((entry) => entry.isIntersecting)) return
          observer.disconnect()
          void this.iniciar()
        },
        { rootMargin: '200px' }
      )
      observer.observe(this.host.nativeElement)
      destroyRef.onDestroy(() => observer.disconnect())
    })

    effect(() => {
      const farmacias = this.farmacias()
      const principal = this.principalId()
      const theme = this.theme()
      if (this.estado() !== 'listo') return

      // La lista se recalcula con el reloj. Solo se redibuja si cambió algo visible en el mapa,
      // para no devolver la vista a su lugar mientras alguien la mueve.
      const contenido = JSON.stringify([
        theme,
        principal,
        farmacias.map((f) => [f.id, f.direccion, f.esDeTurno]).sort(),
      ])
      if (contenido === this.contenido) return
      this.contenido = contenido
      void untracked(() => this.dibujar(farmacias, principal, theme))
    })

    destroyRef.onDestroy(() => {
      this.dibujo++
      this.limpiar()
    })
  }

  protected async iniciar(): Promise<void> {
    this.estado.set('cargando')
    try {
      await this.loader.load()
      this.estado.set('listo')
    } catch {
      this.estado.set('error')
    }
  }

  private async dibujar(farmacias: Farmacia[], principal: string | undefined, theme: string): Promise<void> {
    const turno = ++this.dibujo
    const maps = window.google.maps

    // El esquema de color de Google Maps solo se define al crear el mapa.
    if (!this.map || this.mapTheme !== theme) {
      const mapId = window.__APP_CONFIG__?.googleMapsMapId?.trim() || environment.googleMapsMapId
      this.limpiar()
      this.mapTheme = theme
      this.map = new maps.Map(this.lienzo().nativeElement, {
        center: CENTRO,
        zoom: 14,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: false,
        // En el teléfono, un dedo sigue desplazando la página.
        gestureHandling: 'cooperative',
        colorScheme: theme === 'dark' ? 'DARK' : 'LIGHT',
        ...(mapId ? { mapId } : {}),
      })
      this.info = new maps.InfoWindow()
    }

    this.limpiar()
    this.sinUbicar.set(0)
    const bounds = new maps.LatLngBounds()
    // Vienen ordenadas por prioridad: la principal se ubica primero.
    for (const f of farmacias) {
      const position = await this.service.ubicar(f.direccion)
      if (turno !== this.dibujo) return
      if (!position) {
        this.sinUbicar.update((n) => n + 1)
        continue
      }
      const destacada = f.id === principal
      const marker = new maps.Marker({
        map: this.map,
        position,
        title: `${f.nombre}, ${f.direccion}`,
        zIndex: destacada ? 30 : f.esDeTurno ? 20 : 10,
        icon: {
          path: destacada ? PIN : maps.SymbolPath.CIRCLE,
          fillColor: f.esDeTurno ? '#0a4a9c' : '#4b545c',
          fillOpacity: 1,
          strokeColor: '#ffffff',
          strokeWeight: destacada ? 3 : 2,
          scale: destacada ? 1.8 : f.esDeTurno ? 10 : 7,
        },
      })
      marker.addListener('click', () => {
        const content = document.createElement('div')
        content.className = 'mapa__info'
        const nombre = document.createElement('strong')
        nombre.textContent = f.nombre
        content.append(nombre, document.createElement('br'), f.direccion)
        this.info.setContent(content)
        this.info.open({ anchor: marker, map: this.map })
      })
      this.markers.push(marker)
      bounds.extend(position)
      if (this.markers.length === 1) {
        this.map.setCenter(position)
        this.map.setZoom(16)
      } else {
        this.map.fitBounds(bounds, 72)
      }
    }
  }

  private limpiar(): void {
    this.markers.forEach((marker) => marker.setMap(null))
    this.markers = []
  }
}
