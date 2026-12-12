import { test, expect } from '@playwright/test'
import { dayColor, pairLabel } from '../overlapFormat'

const {
    parseFilters,
    filterPairs,
} = require('../../../backend/GranuleOverlap/routes/overlaps')

const pair = (date_a, date_b, day_diff, iou) => ({
    properties: { date_a, date_b, day_diff, iou },
})
const PAIRS = [
    pair('2026-12-03', '2026-12-05', 2, 0.9),
    pair('2026-12-05', '2026-12-05', 0, 0.5),
    pair('2026-12-05', '2026-12-06', 1, 0.2),
    pair('2026-12-06', '2026-12-08', 2, 0.49),
]
const count = (query) => filterPairs(PAIRS, parseFilters(query)).length

test.describe('GranuleOverlap @unit', () => {
    test('filters combine, and a date matches either granule', () => {
        expect(count({})).toBe(4)
        expect(count({ min_iou: '0.50' })).toBe(2)
        expect(count({ day_diff: '0' })).toBe(1)
        expect(count({ date: '2026-12-05' })).toBe(3)
        expect(count({ date: '2026-12-05', day_diff: '2' })).toBe(1)
    })

    test('bad filters are refused', () => {
        expect(parseFilters({}).error).toBeUndefined()
        expect(parseFilters({ min_iou: 'x' }).error).toBeTruthy()
        expect(parseFilters({ day_diff: '1.5' }).error).toBeTruthy()
        expect(parseFilters({ limit: '5001' }).error).toBeTruthy()
        expect(parseFilters({ date: '12/5/2026' }).error).toBeTruthy()
    })

    test('labels and colors', () => {
        expect(dayColor(0)).not.toBe(dayColor(1))
        expect(dayColor(40)).toBe(dayColor(9))
        expect(pairLabel(PAIRS[0].properties)).toBe(
            '2026-12-03 → 2026-12-05 · Δ2d · IoU 0.90'
        )
    })
})
