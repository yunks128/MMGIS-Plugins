/**
 * Precomputed granule overlap pairs.
 *
 *   GET /frozon_api/overlaps/summary
 *   GET /frozon_api/overlaps?min_iou&day_diff&date&limit&offset
 *
 * Pairs come from one JSON file, { summary, features }, where each feature is
 * the area two granules share, largest first. It is re-read when it changes.
 */
const fs = require("fs");
const path = require("path");

const FILE =
  process.env.GRANULE_OVERLAP_FILE ||
  path.join(
    process.cwd(),
    "Missions/frozon/Layers/frozon-s1-ew-hh-daily/overlap/overlaps.json"
  );
const DEFAULT_LIMIT = 2000;
const MAX_LIMIT = 5000;

let cache = null;

async function load() {
  const { mtimeMs } = await fs.promises.stat(FILE);
  if (cache == null || cache.mtimeMs !== mtimeMs)
    cache = { mtimeMs, ...JSON.parse(await fs.promises.readFile(FILE, "utf8")) };
  return cache;
}

/** Validates the query. Returns { error } or the filters; absent ones are null. */
function parseFilters(query) {
  const out = {};
  const number = (key, min, max, integer, fallback) => {
    const raw = query[key];
    if (raw == null || raw === "") return (out[key] = fallback);
    const v = Number(raw);
    if (!(v >= min && v <= max) || (integer && !Number.isInteger(v)))
      out.error = `${key} must be ${integer ? "a whole number" : "a number"} from ${min} to ${max}.`;
    out[key] = v;
  };
  number("min_iou", 0, 1, false, null);
  number("day_diff", 0, 366, true, null);
  number("limit", 1, MAX_LIMIT, true, DEFAULT_LIMIT);
  number("offset", 0, 1e9, true, 0);
  out.date = query.date || null;
  if (out.date != null && !/^\d{4}-\d{2}-\d{2}$/.test(out.date))
    out.error = "date must be YYYY-MM-DD.";
  return out;
}

/** A pair matches a date if either of its granules was taken on it. */
function filterPairs(features, f) {
  return features.filter(
    ({ properties: p }) =>
      (f.min_iou == null || p.iou >= f.min_iou) &&
      (f.day_diff == null || p.day_diff === f.day_diff) &&
      (f.date == null || p.date_a === f.date || p.date_b === f.date)
  );
}

function makeRouter(authorize) {
  const router = require("express").Router();

  const respond = (build) => async (req, res) => {
    try {
      build(await load(), req, res);
    } catch (err) {
      const missing = err.code === "ENOENT";
      if (!missing) console.error("GranuleOverlap:", err.message);
      res.status(missing ? 503 : 500).json({
        status: "failure",
        message: missing
          ? "The overlap index is not available."
          : "Failed to read the overlap index.",
      });
    }
  };

  router.get(
    "/summary",
    authorize("site.view"),
    respond((data, req, res) => res.json(data.summary))
  );

  router.get(
    "/",
    authorize("site.view"),
    respond((data, req, res) => {
      const f = parseFilters(req.query);
      if (f.error) {
        res.status(400).json({ status: "failure", message: f.error });
        return;
      }
      const matches = filterPairs(data.features, f);
      const features = matches.slice(f.offset, f.offset + f.limit);
      res.json({
        type: "FeatureCollection",
        geometry_crs: "EPSG:4326",
        count: matches.length,
        returned: features.length,
        limit: f.limit,
        offset: f.offset,
        features,
      });
    })
  );

  return router;
}

module.exports = makeRouter;
module.exports.parseFilters = parseFilters;
module.exports.filterPairs = filterPairs;
