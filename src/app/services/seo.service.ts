import { DOCUMENT } from '@angular/common'
import { inject, Injectable } from '@angular/core'
import { Meta, Title } from '@angular/platform-browser'
import { environment } from '../../environments/environment'
import { Farmacia } from '../models/farmacia'
import { formatFecha } from '../utils/horario'

export interface PreguntaFrecuente {
  pregunta: string
  respuesta: string
}

export interface SeoData {
  /** AAAA-MM-DD, o vacío al prerenderizar: el HTML estático no debe fijar una fecha. */
  fecha: string
  /** null mientras no haya una respuesta válida de la fuente. */
  deTurno: Farmacia[] | null
  principal: Farmacia | null
  preguntas: PreguntaFrecuente[]
}

@Injectable({ providedIn: 'root' })
export class SeoService {
  private readonly document = inject(DOCUMENT)
  private readonly title = inject(Title)
  private readonly meta = inject(Meta)
  private readonly url = `${environment.siteUrl}${environment.seoPath}`

  update({ fecha, deTurno, principal, preguntas }: SeoData): void {
    const [dia, mes] = fecha ? formatFecha(fecha).split(' de ') : []
    const conFecha = fecha ? ` ${dia.padStart(2, '0')} de ${mes}` : ''
    const description = principal
      ? `${principal.nombre}, ${principal.direccion}. Farmacia de turno en Temuco hoy${conFecha}: horario, teléfono y cómo llegar.`
      : `Farmacia de turno en Temuco hoy${conFecha}: dirección, horario, teléfono y cómo llegar.`

    this.title.setTitle(`Farmacias de turno Temuco hoy${conFecha}`)
    this.tag('name', 'description', description)
    this.tag('name', 'robots', 'index,follow,max-image-preview:large')
    this.tag('name', 'author', 'farmaciastemuco.cl')
    for (const [kind, prefix] of [['property', 'og'], ['name', 'twitter']] as const) {
      this.tag(kind, `${prefix}:title`, `Farmacia de turno en Temuco hoy${conFecha}`)
      this.tag(kind, `${prefix}:description`, description)
      this.tag(kind, `${prefix}:image`, `${environment.siteUrl}/logo.png`)
    }
    this.tag('property', 'og:type', 'website')
    this.tag('property', 'og:locale', 'es_CL')
    this.tag('property', 'og:url', this.url)
    this.tag('property', 'og:site_name', 'Farmacias de Turno Temuco')
    this.tag('name', 'twitter:card', 'summary_large_image')
    this.link('canonical')
    this.link('alternate', 'es-CL')
    this.link('alternate', 'x-default')
    this.structuredData(description, deTurno, preguntas)
  }

  private structuredData(description: string, deTurno: Farmacia[] | null, preguntas: PreguntaFrecuente[]): void {
    const temuco = { '@type': 'City', name: 'Temuco' }
    const logo = `${environment.siteUrl}/logo.png`

    this.jsonLd('webpage', {
      '@type': 'WebPage',
      name: 'Farmacia de turno en Temuco hoy',
      description,
      url: this.url,
      inLanguage: 'es-CL',
      about: 'Farmacias de turno y farmacias abiertas hoy en Temuco',
      dateModified: deTurno ? new Date().toISOString() : undefined,
    })
    this.jsonLd('website', {
      '@type': 'WebSite',
      name: 'farmaciastemuco.cl',
      url: environment.siteUrl,
      inLanguage: 'es-CL',
    })
    this.jsonLd('breadcrumb', {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Inicio', item: environment.siteUrl },
        { '@type': 'ListItem', position: 2, name: 'Farmacia de turno en Temuco', item: this.url },
      ],
    })
    this.jsonLd('faq', {
      '@type': 'FAQPage',
      mainEntity: preguntas.map(({ pregunta, respuesta }) => ({
        '@type': 'Question',
        name: pregunta,
        acceptedAnswer: { '@type': 'Answer', text: respuesta },
      })),
    })
    this.jsonLd('organization', {
      '@type': 'Organization',
      name: 'Farmacias de Turno Temuco',
      url: environment.siteUrl,
      logo,
      areaServed: temuco,
    })
    this.jsonLd('localbusiness', {
      '@type': 'LocalBusiness',
      name: 'Farmacias de Turno Temuco',
      description: 'Directorio de farmacias de turno y farmacias abiertas en Temuco.',
      url: this.url,
      image: logo,
      address: {
        '@type': 'PostalAddress',
        addressLocality: 'Temuco',
        addressRegion: 'La Araucanía',
        addressCountry: 'CL',
      },
      areaServed: temuco,
    })
    // Sin datos confiables no se publica la lista: "numberOfItems: 0" sería falso.
    this.jsonLd(
      'itemlist',
      deTurno?.length
        ? {
            '@type': 'ItemList',
            name: 'Farmacias de turno en Temuco',
            numberOfItems: deTurno.length,
            itemListElement: deTurno.map((f, index) => ({
              '@type': 'ListItem',
              position: index + 1,
              item: {
                '@type': 'Pharmacy',
                name: f.nombre,
                address: {
                  '@type': 'PostalAddress',
                  streetAddress: f.direccion || undefined,
                  addressLocality: 'Temuco',
                  addressCountry: 'CL',
                },
                telephone: f.telefono.length === 9 ? `+56${f.telefono}` : f.telefono || undefined,
                openingHoursSpecification:
                  f.horaApertura && f.horaCierre
                    ? { '@type': 'OpeningHoursSpecification', opens: f.horaApertura, closes: f.horaCierre }
                    : undefined,
              },
            })),
          }
        : null
    )
  }

  private tag(kind: 'name' | 'property', key: string, content: string): void {
    this.meta.updateTag({ [kind]: key, content })
  }

  private link(rel: string, hreflang?: string): void {
    const selector = `link[rel="${rel}"]${hreflang ? `[hreflang="${hreflang}"]` : ''}`
    let link = this.document.head.querySelector(selector)
    if (!link) {
      link = this.document.createElement('link')
      link.setAttribute('rel', rel)
      if (hreflang) link.setAttribute('hreflang', hreflang)
      this.document.head.appendChild(link)
    }
    link.setAttribute('href', this.url)
  }

  private jsonLd(name: string, payload: object | null): void {
    const id = `seo-${name}-jsonld`
    this.document.getElementById(id)?.remove()
    if (!payload) return

    const script = this.document.createElement('script')
    script.setAttribute('type', 'application/ld+json')
    script.id = id
    // El contenido viene de una API externa: evita que pueda cerrar la etiqueta.
    script.textContent = JSON.stringify({ '@context': 'https://schema.org', ...payload }).replace(/</g, '\\u003c')
    this.document.head.appendChild(script)
  }
}
