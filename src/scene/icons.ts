const SVG_NS = 'http://www.w3.org/2000/svg';

const BITMAPS = {
  gem0: [
    '....#....',
    '...#+#...',
    '..#+###..',
    '.#+#####.',
    '#########',
    '.#######.',
    '..#####..',
    '...###...',
    '....#....'
  ],
  gem1: [
    '....#....',
    '...#+#...',
    '...###...',
    '..#+###..',
    '..#####..',
    '.#+#####.',
    '.#######.',
    '#########'
  ],
  gem2: [
    '..#####..',
    '.#+#####.',
    '#+#######',
    '#########',
    '#########',
    '.#######.',
    '..#####..'
  ],
  gem3: [
    '..###..',
    '.#+###.',
    '#+#####',
    '#######',
    '#######',
    '.#####.',
    '..###..'
  ],
  gem4: [
    '#######',
    '#+#####',
    '#+#####',
    '#######',
    '#######',
    '#######',
    '#######'
  ],
  gem5: [
    '...#...',
    '.#+###.',
    '#+#####',
    '#######',
    '.#####.',
    '.##.##.'
  ],
  worker: [
    '...#...',
    '.#.#.#.',
    '..###..',
    '###.###',
    '..###..',
    '.#.#.#.',
    '...#...'
  ],
  item: [
    '#####..',
    '#...##.',
    '#...###',
    '#.....#',
    '#.###.#',
    '#.....#',
    '#.###.#',
    '#######'
  ],
  play: [
    '#......',
    '###....',
    '#####..',
    '#######',
    '#####..',
    '###....',
    '#......'
  ],
  pause: [
    '###.###',
    '###.###',
    '###.###',
    '###.###',
    '###.###',
    '###.###',
    '###.###'
  ],
  skip: [
    '#.....#',
    '##....#',
    '###...#',
    '####..#',
    '###...#',
    '##....#',
    '#.....#'
  ],
  close: [
    '##...##',
    '###.###',
    '.#####.',
    '..###..',
    '.#####.',
    '###.###',
    '##...##'
  ],
  brain: [
    '.###.###.',
    '#..#.#..#',
    '#.##.##.#',
    '#..#.#..#',
    '##.#.#.##',
    '.##.#.##.',
    '...###...'
  ],
  galaxy: [
    '..###....',
    '.#...#...',
    '#..#..#..',
    '#.###.#..',
    '#..#..#.#',
    '.#...##..',
    '..###....'
  ],
  system: [
    '..#####..',
    '.#.....#.',
    '#..###..#',
    '#.#####.#',
    '#..###..#',
    '.#.....#.',
    '..#####..'
  ],
  move: [
    '...#...',
    '..###..',
    '.#.#.#.',
    '#######',
    '.#.#.#.',
    '..###..',
    '...#...'
  ],
  cursor: [
    '#....',
    '##...',
    '###..',
    '####.',
    '###..',
    '##...',
    '#....'
  ],
  star: [
    '...#...',
    '...#...',
    '.#####.',
    '#######',
    '.#####.',
    '..#.#..',
    '.#...#.'
  ]
};

function runs(rows: string[], mark: string) {
  let path = '';
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (row[x] !== mark) {
        x++;
        continue;
      }
      let end = x;
      while (end < row.length && row[end] === mark) end++;
      path += `M${x} ${y}h${end - x}v1h-${end - x}z`;
      x = end;
    }
  });
  return path;
}

export function pixelIcon(name: string, { scale = 2, className = '' } = {}) {
  const rows = BITMAPS[name as keyof typeof BITMAPS];
  const width = rows[0].length;
  const height = rows.length;
  const svg = activeDocument.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('width', String(width * scale));
  svg.setAttribute('height', String(height * scale));
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', `pixel-icon ${className}`.trim());
  const body = activeDocument.createElementNS(SVG_NS, 'path');
  body.setAttribute('d', runs(rows, '#'));
  body.setAttribute('fill', 'currentColor');
  svg.appendChild(body);
  const shine = runs(rows, '+');
  if (shine) {
    const highlight = activeDocument.createElementNS(SVG_NS, 'path');
    highlight.setAttribute('d', shine);
    highlight.setAttribute('fill', '#fff');
    highlight.setAttribute('fill-opacity', '0.85');
    svg.appendChild(highlight);
  }
  return svg;
}

export function hydrateIcons(root: ParentNode = activeDocument) {
  root.querySelectorAll<HTMLElement>('[data-icon]').forEach((slot) => {
    const scale = Number(slot.dataset.scale || 2);
    slot.replaceChildren(pixelIcon(slot.dataset.icon ?? '', { scale }));
  });
}
