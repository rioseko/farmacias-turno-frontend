import { isPlatformBrowser, NgTemplateOutlet } from '@angular/common'
import { Component, computed, DestroyRef, effect, inject, PLATFORM_ID, signal } from '@angular/core'
import { MapaComponent } from '../../components/mapa/mapa.component'
import { ThemeToggleComponent } from '../../components/theme-toggle/theme-toggle.component'
import { Farmacia } from '../../models/farmacia'
import { FarmaciasService } from '../../services/farmacias.service'
import { PreguntaFrecuente, SeoService } from '../../services/seo.service'
import { ahoraEnChile, estado, formatFecha, ordenar, vigencia } from '../../utils/horario'
import { separarDireccion, telefonoHref, telefonoVisible } from '../../utils/texto'

type Carga = 'cargando' | 'listo' | 'error'

const REFRESCO_MS = 10 * 60 * 1000

@Component({
  selector: 'app-farmacias-page',
  templateUrl: './farmacias-page.component.html',
  imports: [MapaComponent, NgTemplateOutlet, ThemeToggleComponent],
})
export class FarmaciasPageComponent {
  private readonly service = inject(FarmaciasService)
  private readonly seo = inject(SeoService)
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID))

  private readonly reloj = signal(new Date())
  protected readonly ahora = computed(() => ahoraEnChile(this.reloj()))
  /** Vacía al prerenderizar, para no publicar la fecha del día en que se compiló el sitio. */
  protected readonly fecha = computed(() => (this.isBrowser ? this.ahora().fecha : ''))
  protected readonly fechaLabel = computed(() => formatFecha(this.fecha()))

  protected readonly turnos = signal<Farmacia[]>([])
  protected readonly locales = signal<Farmacia[]>([])
  protected readonly cargaTurnos = signal<Carga>('cargando')
  protected readonly cargaLocales = signal<Carga | 'espera'>('espera')
  protected readonly vista = signal<'turno' | 'todas'>('turno')
  /** Hora de los datos en pantalla cuando falló el último intento de actualizarlos. */
  protected readonly sinActualizarDesde = signal('')
  private consultado = 0

  protected readonly turnosOrdenados = computed(() => ordenar(this.turnos(), this.ahora()))
  protected readonly principal = computed<Farmacia | null>(() => this.turnosOrdenados()[0] ?? null)
  protected readonly situacion = computed(() => {
    const vigencias = this.turnos().map((f) => vigencia(f, this.ahora()))
    if (vigencias.includes('vigente')) return 'al-dia'
    if (vigencias.includes('permanente')) return 'solo-permanente'
    return vigencias.length ? 'vencido' : 'sin-turnos'
  })
  protected readonly ultimaFecha = computed(() =>
    formatFecha(this.turnos().reduce((max, f) => (f.fecha > max ? f.fecha : max), ''))
  )

  protected readonly visibles = computed(() => {
    if (this.vista() === 'turno') return this.turnosOrdenados()
    const deTurno = new Set(this.turnos().map((f) => f.id))
    return ordenar([...this.turnos(), ...this.locales().filter((f) => !deTurno.has(f.id))], this.ahora())
  })
  protected readonly filas = computed(() => this.visibles().filter((f) => f.id !== this.principal()?.id))

  protected readonly preguntas = computed<PreguntaFrecuente[]>(() => {
    const p = this.principal()
    const e = p && estado(p, this.ahora())
    return [
      {
        pregunta: '¿Qué farmacia está de turno hoy en Temuco?',
        respuesta:
          p && e?.abierta !== null && this.situacion() === 'al-dia'
            ? `Hoy, ${this.fechaLabel()}: ${p.nombre}, en ${p.direccion}. ${e?.abierta ? 'Abierta' : 'Cerrada'}, ${e?.detalle}.`
            : 'El turno cambia según el calendario que fija la autoridad sanitaria y que publica el Ministerio de Salud.',
      },
      {
        pregunta: '¿Todas las farmacias de turno atienden 24 horas?',
        respuesta:
          'No. Cada turno tiene su propio horario. Las que atienden las 24 horas durante todo el año se llaman farmacias de urgencia.',
      },
      {
        pregunta: '¿De dónde salen los datos?',
        respuesta:
          'Del listado de farmacias que publica el Ministerio de Salud (MINSAL). Puede haber cambios de última hora: llama antes de salir.',
      },
    ]
  })

  constructor() {
    effect(() =>
      this.seo.update({
        fecha: this.fecha(),
        deTurno:
          this.cargaTurnos() === 'listo'
            ? this.turnosOrdenados().filter((f) => vigencia(f, this.ahora()) !== 'vencido')
            : null,
        principal: this.situacion() === 'al-dia' ? this.principal() : null,
        preguntas: this.preguntas(),
      })
    )

    // En el servidor no se consulta: quedarían publicados los turnos del día de compilación.
    if (!this.isBrowser) return

    void this.cargar()
    const tic = () => {
      if (document.visibilityState !== 'visible') return
      const dia = this.ahora().fecha
      this.reloj.set(new Date())
      const cambioDeDia = dia !== this.ahora().fecha
      if (this.cargaTurnos() === 'listo' && (cambioDeDia || Date.now() - this.consultado > REFRESCO_MS)) {
        void this.cargar()
      }
    }
    const intervalId = window.setInterval(tic, 30000)
    document.addEventListener('visibilitychange', tic)
    inject(DestroyRef).onDestroy(() => {
      window.clearInterval(intervalId)
      document.removeEventListener('visibilitychange', tic)
    })
  }

  protected async cargar(): Promise<void> {
    const habiaDatos = this.cargaTurnos() === 'listo'
    const horaAnterior = this.sinActualizarDesde() || this.horaDe(this.consultado)
    this.consultado = Date.now()
    if (!habiaDatos) this.cargaTurnos.set('cargando')

    try {
      this.turnos.set(await this.service.getTurnos())
      this.reloj.set(new Date())
      this.sinActualizarDesde.set('')
      this.cargaTurnos.set('listo')
    } catch {
      if (habiaDatos) this.sinActualizarDesde.set(horaAnterior)
      else this.cargaTurnos.set('error')
    }
  }

  protected ver(vista: 'turno' | 'todas'): void {
    this.vista.set(vista)
    // El listado completo pesa el doble que el de turnos: se baja solo si se pide.
    if (vista === 'todas' && (this.cargaLocales() === 'espera' || this.cargaLocales() === 'error')) {
      void this.cargarLocales()
    }
  }

  protected async cargarLocales(): Promise<void> {
    this.cargaLocales.set('cargando')
    try {
      this.locales.set(await this.service.getLocales())
      this.cargaLocales.set('listo')
    } catch {
      this.cargaLocales.set('error')
    }
  }

  protected estadoDe(f: Farmacia) {
    return estado(f, this.ahora())
  }

  protected placa(f: Farmacia) {
    return separarDireccion(f.direccion || 'Dirección no informada')
  }

  protected rotulo(f: Farmacia): string {
    const v = vigencia(f, this.ahora())
    return v === 'vigente' ? 'De turno' : v === 'permanente' ? '24 horas' : 'Turno anterior'
  }

  protected nota(f: Farmacia): string {
    return vigencia(f, this.ahora()) === 'permanente'
      ? `Registro del MINSAL con fecha ${formatFecha(f.fecha)}. Llama antes de ir.`
      : ''
  }

  protected rutaHref(f: Farmacia): string {
    const destino = `${f.direccion || f.nombre}, Temuco, Chile`.replace(/\u2011/g, '-')
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destino)}`
  }

  protected readonly telefonoHref = telefonoHref
  protected readonly telefonoVisible = telefonoVisible

  private horaDe(timestamp: number): string {
    return new Intl.DateTimeFormat('es-CL', {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone: 'America/Santiago',
    }).format(timestamp)
  }
}
