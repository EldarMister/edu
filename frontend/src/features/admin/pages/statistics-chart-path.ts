export function smoothRevenuePath(points: readonly (readonly [number, number])[]): string {
  if (!points.length) return '';
  let path = `M ${points[0][0]} ${points[0][1]}`;
  for (let index = 1; index < points.length; index++) {
    const [previousX, previousY] = points[index - 1];
    const [x, y] = points[index];
    const middleX = (previousX + x) / 2;
    path += ` C ${middleX} ${previousY}, ${middleX} ${y}, ${x} ${y}`;
  }
  return path;
}
