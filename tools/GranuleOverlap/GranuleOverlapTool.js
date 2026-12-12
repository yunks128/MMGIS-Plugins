import $ from 'jquery'
import L_ from '@basics/Layers_/Layers_'
import Map_ from '@basics/Map_/Map_'

import { dayColor, pairLabel, pairDetails } from './overlapFormat'
import './GranuleOverlapTool.css'

const L = window.L

const IOU_LEVELS = [
    ['', 'Any'],
    ['0.30', '≥ 0.30 (low)'],
    ['0.50', '≥ 0.50 (medium)'],
    ['0.70', '≥ 0.70 (high)'],
    ['0.90', '≥ 0.90 (very high)'],
]
const MAX_LISTED = 200

const option = ([value, text]) => $('<option>').val(value).text(text)

const GranuleOverlapTool = {
    height: 0,
    width: 380,
    vars: {},
    layer: null,
    selected: null,
    request: 0,
    MMGISInterface: null,
    initialize: function () {
        this.vars = L_.getToolVars('granuleoverlap') || {}
        if (L_.UserInterface_?.isMobile === true) {
            this.width = 'full'
            this.height = 500
        }
    },
    make: function () {
        this.MMGISInterface = new interfaceWithMMGIS()
    },
    destroy: function () {
        this.MMGISInterface.separateFromMMGIS()
    },
    getUrlString: function () {
        return ''
    },
    fetch: async function (path) {
        const root = window.mmgisglobal?.ROOT_PATH || ''
        const route = this.vars.apiRoute || 'frozon_api'
        const res = await fetch(`${root}/${route}/overlaps${path}`, {
            credentials: 'include',
        })
        if (res.status === 503)
            throw new Error('The overlap index is not available yet.')
        if (!res.ok) throw new Error(`Request failed (${res.status}).`)
        return res.json()
    },
    clear: function () {
        this.request++ // drops any answer still on its way
        Map_.rmNotNull(this.layer)
        this.layer = null
        this.selected = null
    },
    draw: function (geojson) {
        this.clear()
        if (!geojson.features.length) return []
        const layers = []
        this.layer = L.geoJSON(geojson, {
            style: (f) => this.style(f),
            onEachFeature: (feature, layer) => {
                layers.push(layer)
                // Built as text nodes, so nothing in the data is read as HTML
                layer.bindPopup(() => {
                    const el = $('<div>').addClass('granuleOverlapPopup')
                    $('<b>').text('Granule overlap').appendTo(el)
                    pairDetails(feature.properties).forEach((line) =>
                        $('<div>').text(line).appendTo(el)
                    )
                    return el[0]
                })
            },
        }).addTo(Map_.map)
        this.zoomTo(layers, 6)
        return layers
    },
    style: function (feature) {
        const color = dayColor(feature.properties.day_diff)
        return {
            color,
            weight: 1.5,
            opacity: 0.9,
            fillColor: color,
            fillOpacity: 0.25,
        }
    },
    // fitBounds() boxes the shapes in lat/lng, which is far too large an area
    // for shapes near the pole on a polar map. Box them in map pixels instead.
    zoomTo: function (layers, maxZoom) {
        const map = Map_.map
        const z = map.getZoom()
        const box = L.bounds([])
        layers.forEach((layer) =>
            layer
                .getLatLngs()
                .flat(Infinity)
                .forEach((ll) => box.extend(map.project(ll, z)))
        )
        if (!box.isValid()) return
        const size = box.getSize()
        const view = map.getSize()
        // The panel lies over the left of the map: fit and center beside it
        const covered =
            this.width === 'full'
                ? 0
                : Math.max(
                      0,
                      $('#toolPanel')[0].getBoundingClientRect().right -
                          map.getContainer().getBoundingClientRect().left
                  )
        const scale =
            Math.min((view.x - covered) / size.x, view.y / size.y) * 0.8
        const zoom = Math.max(
            map.getMinZoom(),
            Math.min(maxZoom, Math.floor(map.getScaleZoom(scale, z)))
        )
        const center = box
            .getCenter()
            .multiplyBy(map.getZoomScale(zoom, z))
            .subtract([covered / 2, 0])
        map.setView(map.unproject(center, zoom), zoom)
    },
    select: function (layer) {
        if (this.selected) this.selected.setStyle(this.style(this.selected.feature))
        this.selected = layer
        layer.setStyle({ color: 'white', weight: 3, fillOpacity: 0.5 })
        layer.bringToFront()
        this.zoomTo([layer], 7)
    },
}

function interfaceWithMMGIS() {
    this.separateFromMMGIS = function () {
        GranuleOverlapTool.clear()
        GranuleOverlapTool.MMGISInterface = null
        panel.empty()
    }

    const panel = $(
        L_.UserInterface_?.isMobile === true ? '#tools' : '#toolPanel'
    )
    panel.css('background', 'var(--color-k)').empty()
    $(
        '<div class="mmgisToolHeader"><div><div class="mmgisToolTitle">Granule Overlap</div></div></div>'
    ).appendTo(panel)
    const el = $('<div id="granuleOverlapPanel">').appendTo(panel)

    const select = (id, label, options) => {
        $('<label>').attr('for', id).text(label).appendTo(el)
        return $('<select>').attr('id', id).append(options.map(option)).appendTo(el)
    }
    select('granuleOverlapLayer', 'Layer', [['', 'Sentinel-1 EW HH (Daily)']])
    const iou = select('granuleOverlapIou', 'Correlation level (IoU)', IOU_LEVELS)
    const days = select('granuleOverlapDays', 'Days apart', [['', 'Any']])
    const date = select('granuleOverlapDate', 'Date', [['', 'Any date']])

    const buttons = $('<div class="granuleOverlapButtons">').appendTo(el)
    const run = $('<button type="button">').text('Show overlaps').appendTo(buttons)
    const clear = $('<button type="button">').text('Clear').appendTo(buttons)
    const statusEl = $('<div id="granuleOverlapStatus" role="status">').appendTo(el)
    const results = $(
        '<div id="granuleOverlapResults" class="mmgisScrollbar">'
    ).appendTo(el)

    const status = (text, isError) =>
        statusEl.text(text).toggleClass('error', isError === true)

    status('Loading overlap index…')
    GranuleOverlapTool.fetch('/summary')
        .then((s) => {
            for (const d of s.dates || []) date.append(option([d, d]))
            for (let n = 1; n <= (s.max_day_diff || 0); n++)
                days.append(option([n, `${n} day${n > 1 ? 's' : ''}`]))
            const range = s.date_range ? ` over ${s.date_range.join(' – ')}` : ''
            status(
                `${(s.n_pairs || 0).toLocaleString('en-US')} overlap pairs${range}`
            )
        })
        .catch((err) => status(err.message, true))

    run.on('click', async () => {
        const params = new URLSearchParams({
            format: 'geojson',
            limit: GranuleOverlapTool.vars.maxFeatures || 2000,
        })
        if (iou.val()) params.set('min_iou', iou.val())
        if (days.val()) params.set('day_diff', days.val())
        if (date.val()) params.set('date', date.val())

        const request = ++GranuleOverlapTool.request
        status('Querying…')
        run.prop('disabled', true)
        try {
            const data = await GranuleOverlapTool.fetch(`?${params}`)
            if (request !== GranuleOverlapTool.request) return
            const layers = GranuleOverlapTool.draw(data)
            results.empty()
            layers.slice(0, MAX_LISTED).forEach((layer) => {
                const p = layer.feature.properties
                const row = $('<button type="button" class="granuleOverlapPair">')
                $('<span>').css('background', dayColor(p.day_diff)).appendTo(row)
                row.append(document.createTextNode(pairLabel(p)))
                row.on('click', () => {
                    results.children('.selected').removeClass('selected')
                    row.addClass('selected')
                    GranuleOverlapTool.select(layer)
                })
                results.append(row)
            })
            const listed =
                layers.length > MAX_LISTED
                    ? ` The largest ${MAX_LISTED} are listed.`
                    : ''
            status(
                layers.length
                    ? `Showing ${layers.length.toLocaleString(
                          'en-US'
                      )} of ${data.count.toLocaleString('en-US')} overlaps.${listed}`
                    : 'No overlaps match those filters.'
            )
        } catch (err) {
            if (request !== GranuleOverlapTool.request) return
            results.empty()
            status(err.message, true)
        } finally {
            run.prop('disabled', false)
        }
    })

    clear.on('click', () => {
        GranuleOverlapTool.clear()
        results.empty()
        status('Cleared.')
    })
}

export default GranuleOverlapTool
