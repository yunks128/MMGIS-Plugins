// Colors by days apart: same day, 1 day, 2 days, ... 9 or more.
const DAY_COLORS = [
    '#9e9e9e',
    '#4fc3f7',
    '#4dd0e1',
    '#4db6ac',
    '#81c784',
    '#dce775',
    '#ffd54f',
    '#ffb74d',
    '#ff8a65',
    '#e57373',
]

export function dayColor(days) {
    return DAY_COLORS[Math.min(Math.max(days || 0, 0), DAY_COLORS.length - 1)]
}

export function pairLabel(p) {
    const iou = p.iou == null ? '—' : p.iou.toFixed(2)
    return `${p.date_a} → ${p.date_b} · Δ${p.day_diff}d · IoU ${iou}`
}

export function pairDetails(p) {
    const hours = p.dt_hours == null ? '' : ` (${p.dt_hours.toFixed(1)} h)`
    const iou = p.iou == null ? '—' : p.iou.toFixed(3)
    const km2 = Math.round(p.intersect_km2 || 0).toLocaleString('en-US')
    return [
        `${p.day_diff} day(s) apart${hours}`,
        `IoU ${iou} · shared ${km2} km²`,
        `A: ${p.granule_a || ''}`,
        `B: ${p.granule_b || ''}`,
    ]
}
