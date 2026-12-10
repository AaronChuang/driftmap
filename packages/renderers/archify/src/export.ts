import {createContext} from 'react'
import {fileNameLength, lightTextSum} from './constants.js'

/** Saves a file through the host (`RendererProps.saveFile`), with the name a diagram's image takes. */
export interface DiagramSaving {
  save: (name: string, bytes: Uint8Array) => Promise<void>
  /** The file name's stem: the projection's and the diagram's. */
  name: string
}

/** How the diagrams in view save their image; none where the host can't. */
export const SavingContext = createContext<DiagramSaving | undefined>(undefined)

/** The SVG properties Archify's stylesheet sets, written into the copy so it draws the same without the page. */
const PROPERTIES = [
  'fill',
  'fill-opacity',
  'stroke',
  'stroke-width',
  'stroke-dasharray',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-opacity',
  'opacity',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'letter-spacing',
  'text-anchor',
  'dominant-baseline',
  'visibility',
  'display',
  'color',
]

/**
 * `svg` as PNG bytes at `scale` (2 for a sharp image on a high-density screen), on `background`. The copy carries the
 * computed styles of every element, since the image is drawn outside this page's stylesheets.
 */
export async function diagramPng(svg: SVGSVGElement, width: number, height: number, background: string, scale = 2): Promise<Uint8Array> {
  const copy = svg.cloneNode(true)
  if (!(copy instanceof SVGSVGElement)) throw new TypeError('The diagram is not an SVG')
  const originals = [svg, ...svg.querySelectorAll('*')]
  const copies = [copy, ...copy.querySelectorAll('*')]
  originals.forEach((original, index) => {
    const target = copies[index]
    if (!(target instanceof SVGElement)) return
    const computed = getComputedStyle(original)
    for (const property of PROPERTIES) target.style.setProperty(property, computed.getPropertyValue(property))
  })
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  copy.setAttribute('width', String(width))
  copy.setAttribute('height', String(height))
  const text = new XMLSerializer().serializeToString(copy)
  const image = new Image()
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(width * scale)
  canvas.height = Math.ceil(height * scale)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('The browser gives no canvas to draw on')
  context.fillStyle = background
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.scale(scale, scale)
  context.drawImage(image, 0, 0, width, height)
  const blob = await new Promise<Blob | null>(resolve => {
    canvas.toBlob(resolve, 'image/png')
  })
  if (!blob) throw new Error('The browser could not encode the image')
  return new Uint8Array(await blob.arrayBuffer())
}

/**
 * The color the diagram is drawn on, behind `element`: the first ancestor's background that isn't transparent, else
 * dark or white by whether the text there is light.
 */
export function backgroundOf(element: Element): string {
  for (let current: Element | null = element; current; current = current.parentElement) {
    const color = getComputedStyle(current).backgroundColor
    if (color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent') return color
  }
  const [red = 0, green = 0, blue = 0] = (getComputedStyle(element).color.match(/\d+(?:\.\d+)?/gu) ?? []).map(Number)
  return red + green + blue > lightTextSum ? '#0d1117' : '#ffffff'
}

/** A file name from `parts`, without the characters file systems refuse. */
export function fileName(parts: readonly string[], extension: string): string {
  const stem = parts
    .map(part => part.trim())
    .filter(Boolean)
    .join(' - ')
    .replaceAll(/[\\/:*?"<>|\0]/gu, '-')
    .slice(0, fileNameLength)
  return `${stem || 'diagram'}.${extension}`
}
