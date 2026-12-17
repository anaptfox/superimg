export function checkSize(width: number, height: number) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width * height > 2 ** 24) {
    throw new RangeError("Expected positive integer dimensions and at most 16,777,216 cells");
  }
}
