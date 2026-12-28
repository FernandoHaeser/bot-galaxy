const TRIM = 0.02;

function percentile(sorted, fraction) {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * fraction)))];
}

export function createFraming({ capacity, fieldOfView }) {
  const axis = new Float32Array(capacity);
  const distances = new Float32Array(capacity);
  const tangent = Math.tan((fieldOfView * Math.PI) / 360);

  function sphere(positions, count, outCenter) {
    for (let component = 0; component < 3; component++) {
      for (let index = 0; index < count; index++) axis[index] = positions[index * 3 + component];
      const sorted = axis.subarray(0, count).sort();
      outCenter[component] = (percentile(sorted, TRIM) + percentile(sorted, 1 - TRIM)) / 2;
    }
    for (let index = 0; index < count; index++) {
      distances[index] = Math.hypot(
        positions[index * 3] - outCenter[0],
        positions[index * 3 + 1] - outCenter[1],
        positions[index * 3 + 2] - outCenter[2]
      );
    }
    return percentile(distances.subarray(0, count).sort(), 1 - TRIM);
  }

  function distanceFor(radius, viewHeight, freeWidth, freeHeight, fill) {
    const screenRadius = (fill * Math.min(freeWidth, freeHeight)) / 2;
    const kappa = viewHeight / 2 / tangent;
    return radius / Math.sin(Math.atan(screenRadius / kappa));
  }

  return { sphere, distanceFor };
}
