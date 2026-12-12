/**
 * Assistant example queries, built from the mission's own layers.
 *
 * Nothing here names a dataset, region or date: every layer-specific
 * suggestion is filled in from the layer configs (display name, type, value
 * range and units, time support), so the chips and the ▶ demo sequence make
 * sense for whatever mission is loaded. A mission can still pin its own lists
 * through the AgentChat tool variables `exampleQueries` and `demoQueries`.
 *
 * Pure functions, no MMGIS imports, so they can be unit tested.
 */

// Phrasings that work for any mission.
export const GENERIC_SUGGESTIONS = [
    'List layers',
    'Which layers can I analyze?',
    'What layers are visible right now?',
    'What time range is available for the current layer?',
    'Move the time slider to the latest date',
    'Tell me about MMGIS',
]

const HIDDEN_TYPES = new Set(['header'])

function toNumber(v) {
    if (v == null || v === '') return null
    const n = Number(v)
    return Number.isFinite(n) ? n : null
}

/** Round to two significant figures so thresholds read naturally (0.25, 10, 1500). */
export function niceNumber(v) {
    if (!Number.isFinite(v) || v === 0) return 0
    const mag = Math.pow(10, Math.floor(Math.log10(Math.abs(v))) - 1)
    const r = Math.round(v / mag) * mag
    // strip float noise such as 0.30000000000000004
    return Number.parseFloat(r.toPrecision(2))
}

function formatValue(v, units) {
    const u = (units || '').trim()
    if (!u) return String(v)
    if (u === '%' || u === '°' || u.startsWith('°')) return `${v}${u}`
    return `${v} ${u}`
}

/**
 * Normalise MMGIS layer configs into the few facts the suggestions need.
 * @param {Array|Object} configs  L_.layers.data (object) or an array of layer configs
 * @param {Object} [opts]
 * @param {Set|string[]} [opts.visible]  names or display names currently on
 */
export function describeLayers(configs, opts = {}) {
    const list = Array.isArray(configs) ? configs : Object.values(configs || {})
    const visible = new Set(opts.visible || [])
    const out = []
    const seen = new Set()
    for (const l of list) {
        if (!l || typeof l !== 'object') continue
        if (HIDDEN_TYPES.has(l.type)) continue
        const label = String(
            l.display_name || l.displayName || l.title || l.name || ''
        ).trim()
        if (!label || seen.has(label)) continue
        seen.add(label)
        const min = toNumber(l.cogMin)
        const max = toNumber(l.cogMax)
        const isRaster = l.type === 'tile' || l.type === 'image'
        const analyzable =
            isRaster && l.cogTransform === true && min != null && max != null && max > min
        out.push({
            label,
            type: l.type,
            units: (l.cogUnits || '').trim(),
            min,
            max,
            analyzable,
            timeEnabled: l.time?.enabled === true,
            visible: visible.has(label) || visible.has(l.name),
        })
    }
    return out
}

/** A threshold in the upper half of the layer's display range. */
export function thresholdFor(layer) {
    if (!layer || layer.min == null || layer.max == null) return null
    return niceNumber(layer.min + (layer.max - layer.min) * 0.6)
}

/** Machine IDs such as "frozon-sfno-sic-forecast" make poor example text. */
export function isReadableLabel(label) {
    return /\s/.test(label) || !/[-_]/.test(label)
}

/** Readable labels first, keeping the original order within each group. */
function readableFirst(list) {
    return [
        ...list.filter((l) => isReadableLabel(l.label)),
        ...list.filter((l) => !isReadableLabel(l.label)),
    ]
}

function pick(list, rng) {
    return list.length ? list[Math.floor(rng() * list.length)] : null
}

function shuffle(list, rng) {
    const a = list.slice()
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1))
        ;[a[i], a[j]] = [a[j], a[i]]
    }
    return a
}

/** Suggestions for one layer, from what its config says it supports. */
export function suggestionsForLayer(layer) {
    const s = []
    if (!layer) return s
    s.push(`Turn on ${layer.label}`)
    if (layer.analyzable) {
        s.push(`Show statistics for ${layer.label}`)
        const t = thresholdFor(layer)
        if (t != null)
            s.push(
                `Highlight areas where ${layer.label} exceeds ${formatValue(
                    t,
                    layer.units
                )}`
            )
    }
    if (layer.timeEnabled)
        s.push(`What dates are available for ${layer.label}?`)
    if (layer.type === 'vector' || layer.type === 'query')
        s.push(`Zoom to ${layer.label}`)
    return s
}

/** Two analyzable layers measured in the same units can be compared. */
export function comparablePairs(layers) {
    const byUnits = new Map()
    for (const l of layers) {
        if (!l.analyzable || !l.units) continue
        if (!byUnits.has(l.units)) byUnits.set(l.units, [])
        byUnits.get(l.units).push(l)
    }
    const pairs = []
    for (const group of byUnits.values()) {
        const g = readableFirst(group)
        group.length = 0
        group.push(...g)
    }
    for (const group of byUnits.values())
        for (let i = 0; i + 1 < group.length; i++)
            pairs.push([group[i], group[i + 1]])
    return pairs
}

function parseList(v) {
    if (Array.isArray(v))
        return v.map((x) => (typeof x === 'string' ? x.trim() : '')).filter(Boolean)
    if (typeof v === 'string')
        return v
            .split(/\r?\n/)
            .map((x) => x.trim())
            .filter(Boolean)
    return []
}

/**
 * Pool the welcome chips and input placeholder draw from.
 * Visible layers are featured first; otherwise layers are sampled across the
 * catalog so the chips don't all name the same dataset.
 */
export function buildSuggestionPool({ layers = [], overrides, rng = Math.random } = {}) {
    const custom = parseList(overrides)
    if (custom.length) return custom

    const pool = [...GENERIC_SUGGESTIONS]
    const featured = [
        ...layers.filter((l) => l.visible),
        ...readableFirst(
            shuffle(
                layers.filter((l) => !l.visible),
                rng
            )
        ),
    ].slice(0, 6)
    for (const l of featured) {
        const options = suggestionsForLayer(l)
        // one or two phrasings per layer keeps the chips varied
        shuffle(options, rng)
            .slice(0, 2)
            .forEach((s) => pool.push(s))
    }
    const pair = pick(comparablePairs(layers), rng)
    if (pair) pool.push(`Compare ${pair[0].label} and ${pair[1].label}`)
    if (!layers.length) pool.push('Show available data layers')
    return Array.from(new Set(pool))
}

/**
 * Ordered sequence for the ▶ demo button: a short tour that only uses
 * layers this mission actually has.
 */
export function buildDemoQueries({ layers = [], overrides } = {}) {
    const custom = parseList(overrides)
    if (custom.length) return custom

    const q = ['List layers']
    const analyzable = readableFirst(layers.filter((l) => l.analyzable))
    const main =
        analyzable.find((l) => l.timeEnabled) ||
        analyzable[0] ||
        readableFirst(layers)[0]
    if (main) {
        q.push(`Turn on ${main.label}`)
        if (main.timeEnabled) q.push('Move the time slider to the latest date')
        if (main.analyzable) {
            q.push(`Show statistics for ${main.label}`)
            const t = thresholdFor(main)
            if (t != null)
                q.push(
                    `Highlight areas where ${main.label} exceeds ${formatValue(
                        t,
                        main.units
                    )}`,
                    'Clear the highlight'
                )
        }
    }
    const pair = comparablePairs(layers)[0]
    if (pair) q.push(`Compare ${pair[0].label} and ${pair[1].label}`)
    const vector = layers.find((l) => l.type === 'vector')
    if (vector) q.push(`Zoom to ${vector.label}`)
    if (main) q.push(`Turn off ${main.label}`)
    q.push('Tell me about MMGIS')
    return Array.from(new Set(q))
}

/**
 * Follow-up chips after a conversation turn, keyed off what was just
 * discussed and which layers are on.
 */
export function buildContextualSuggestions({
    layers = [],
    lastUser = '',
    lastAssistant = '',
}) {
    const user = String(lastUser).toLowerCase()
    const both = `${user} ${String(lastAssistant).toLowerCase()}`
    const visible = layers.filter((l) => l.visible)
    const focus =
        // longest match wins, so "SWOT SSHA Daily 100 m" beats "SWOT SSHA"
        layers
            .filter((l) => both.includes(l.label.toLowerCase()))
            .sort((a, b) => b.label.length - a.label.length)[0] ||
        visible.find((l) => l.analyzable) ||
        visible[0] ||
        null
    const s = []

    if (focus) {
        s.push(...suggestionsForLayer(focus).filter((x) => !x.startsWith('Turn on')))
        if (focus.visible) s.push(`Set ${focus.label} opacity to 50%`)
        const partner = layers.find(
            (l) => l !== focus && l.analyzable && focus.analyzable && l.units && l.units === focus.units
        )
        if (partner) s.push(`Compare ${focus.label} and ${partner.label}`)
    }
    if (/\blayer/.test(both)) s.push('What other layers are available?')
    if (/\b(time|date|day|month|year)\b/.test(both))
        s.push('Move the time slider to the latest date', 'Show available time range')
    if (/\b(zoom|region|area|extent)\b/.test(user))
        s.push('What layers are visible in this area?')
    if (/\b(statistic|mean|analy[sz]e|average)\b/.test(user))
        s.push('Which layers can I analyze?')
    return Array.from(new Set(s))
}
