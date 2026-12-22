const LN2_HIGH = 6.9314718036912381649e-1;
const LN2_LOW = 1.90821492927058770002e-10;
const L1 = 6.66666666666673513e-1;
const L2 = 3.999999999940941908e-1;
const L3 = 2.857142874366239149e-1;
const L4 = 2.222219843214978396e-1;
const L5 = 1.818357216161805012e-1;
const L6 = 1.531383769920937332e-1;
const L7 = 1.479819860511658591e-1;

const view = new DataView(new ArrayBuffer(8));

/**
 * Natural logarithm for positive normal numbers, after the fdlibm algorithm.
 * ECMAScript leaves the precision of Math.log to the implementation. This one
 * uses only operations with one correct IEEE 754 result, so every conforming
 * engine returns the same bits.
 */
export function portableLn(value: number): number {
  if (!(value >= 2.2250738585072014e-308 && value <= Number.MAX_VALUE)) {
    throw new RangeError("portableLn requires a positive normal number.");
  }
  view.setFloat64(0, value);
  const high = view.getUint32(0);
  let exponent = (high >>> 20) - 1023;
  view.setUint32(0, (high & 0x000f_ffff) | 0x3ff0_0000);
  let mantissa = view.getFloat64(0);
  if (mantissa > Math.SQRT2) {
    mantissa /= 2;
    exponent += 1;
  }
  const f = mantissa - 1;
  const s = f / (2 + f);
  const z = s * s;
  const w = z * z;
  const remainder =
    z * (L1 + w * (L3 + w * (L5 + w * L7))) + w * (L2 + w * (L4 + w * L6));
  const half = 0.5 * f * f;
  return (
    exponent * LN2_HIGH -
    (half - (s * (half + remainder) + exponent * LN2_LOW) - f)
  );
}
