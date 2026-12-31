/* Geodesy for distance and angle measurements. All geometry is
 * read-only. A mapped location is an estimate, especially at clipped edges. */
(function (global) {
  "use strict";

  // Local east/north feet per degree, using the NAD83 (GRS80) ellipsoid.
  function scale(lat) {
    const rad = Math.PI / 180, e2 = 0.0066943800229;
    const d = 1 - e2 * Math.sin(lat * rad) ** 2;
    const k = 6378137 * rad / (0.3048 * Math.sqrt(d));
    return [k * Math.cos(lat * rad), k * (1 - e2) / d];
  }
  function distanceFeet(a, b) {
    const [sx, sy] = scale((+a.lat + +b.lat) / 2);
    return Math.hypot((b.lng - a.lng) * sx, (b.lat - a.lat) * sy);
  }

  // Vincenty's direct and inverse equations on GRS80 (Survey Review, 1975).
  // Work in feet throughout. Azimuth is the initial heading clockwise from
  // true north, so entering a leg and measuring it use the same convention.
  const rad = Math.PI / 180, flattening = 1 / 298.257222101;
  const minorFeet = 6378137 * (1 - flattening) / 0.3048;
  const reduced = lat => Math.atan((1 - flattening) * Math.tan(lat * rad));
  function arcTerms(cosSqAlpha) {
    const u = cosSqAlpha * ((1 - flattening) ** -2 - 1);
    const A = 1 + u / 16384 * (4096 + u * (-768 + u * (320 - 175 * u)));
    const B = u / 1024 * (256 + u * (-128 + u * (74 - 47 * u)));
    function correction(sigma, mid) {
      const s = Math.sin(sigma), c = Math.cos(sigma);
      return B * s * (mid + B / 4 * (c * (2 * mid ** 2 - 1) -
        B / 6 * mid * (4 * s ** 2 - 3) * (4 * mid ** 2 - 3)));
    }
    return {radius: minorFeet * A, correction};
  }
  function longitudeCorrection(sinAlpha, sigma, mid) {
    const sq = 1 - sinAlpha ** 2, f = flattening;
    const C = f / 16 * sq * (4 + f * (4 - 3 * sq));
    return (1 - C) * f * sinAlpha * (sigma + C * Math.sin(sigma) *
      (mid + C * Math.cos(sigma) * (2 * mid ** 2 - 1)));
  }
  function destination(from, azimuth, feet) {
    const u = reduced(from.lat), su = Math.sin(u), cu = Math.cos(u);
    const heading = azimuth * rad, east = Math.sin(heading), north = Math.cos(heading);
    const sinAlpha = cu * east, start = Math.atan2(su, cu * north);
    const {radius, correction} = arcTerms(1 - sinAlpha ** 2);
    const angle = feet / radius;
    let sigma = angle;
    for (let i = 0; i < 12; i++) {
      const next = angle + correction(sigma, Math.cos(2 * start + sigma));
      if (Math.abs(next - sigma) < 1e-14) break;
      sigma = next;
    }
    const s = Math.sin(sigma), c = Math.cos(sigma);
    const lat = Math.atan2(su * c + cu * s * north,
      (1 - flattening) * Math.hypot(sinAlpha, su * s - cu * c * north)) / rad;
    const delta = Math.atan2(s * east, cu * c - su * s * north) -
      longitudeCorrection(sinAlpha, sigma, Math.cos(2 * start + sigma));
    return {lat, lng: (from.lng + delta / rad + 540) % 360 - 180};
  }
  function legBetween(from, to) {
    const a = reduced(from.lat), b = reduced(to.lat);
    const sa = Math.sin(a), ca = Math.cos(a), sb = Math.sin(b), cb = Math.cos(b);
    const delta = (to.lng - from.lng) * rad;
    let lambda = delta;
    for (let i = 0; i < 32; i++) {
      const east = cb * Math.sin(lambda), north = ca * sb - sa * cb * Math.cos(lambda);
      const s = Math.hypot(east, north), c = sa * sb + ca * cb * Math.cos(lambda);
      if (!s) return {azimuth: null, feet: 0};
      const sigma = Math.atan2(s, c), sinAlpha = ca * east / s;
      const sq = 1 - sinAlpha ** 2, mid = sq > 1e-15 ? c - 2 * sa * sb / sq : 0;
      const next = delta + longitudeCorrection(sinAlpha, sigma, mid);
      if (Math.abs(next - lambda) < 1e-14) {
        const {radius, correction} = arcTerms(sq);
        return {azimuth: (Math.atan2(east, north) / rad + 360) % 360,
          feet: radius * (sigma - correction(sigma, mid))};
      }
      lambda = next;
    }
    return null; // Near-antipodal coordinates have no reliable Vincenty solution.
  }

  global.NMManualPLSS = {destination, legBetween, distanceFeet, feetPerDegree: scale};
})(window);
