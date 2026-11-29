import assert from 'node:assert/strict';
import test from 'node:test';
import { fitHacRegression } from '../src/statistical-inference.js';

// Golden values computed INDEPENDENTLY with a NumPy reference implementation
// written from the Bartlett-kernel Newey-West formula, and cross-checked against
// statsmodels 0.15.0 OLS(cov_type='HAC', use_correction=True). Agreement < 1e-11.
const T_A = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const Y_A = [1.0, 1.4, 2.1, 2.0, 2.9, 3.6, 3.4, 4.5, 4.9, 4.7, 5.8, 6.4];
const X_A = T_A.map((t) => [1, t]);

const Y_B = [2.0, 3.0, 2.5, 4.0, 3.5];
const X_B = [0, 1, 2, 3, 4].map((t) => [1, t]);

const Y_C = [0.3, 1.2, 0.8, 2.2, 1.9, 3.1, 2.7, 3.9];
const X_C = [0, 1, 2, 3, 4, 5, 6, 7].map((t) => [1, t]);

const TOL = 1e-10;
const near = (actual, expected, label) => {
  assert.ok(Math.abs(actual - expected) < TOL, `${label}: ${actual} != ${expected}`);
};

test('HAC golden: n=12 trend model, Bartlett lag 2 matches independent reference', () => {
  const result = fitHacRegression(Y_A, X_A, { bandwidth: 2 });
  assert.equal(result.valid, true);
  assert.equal(result.bandwidth, 2);
  near(result.coefficients[0], 0.937179487179, 'intercept beta');
  near(result.coefficients[1], 0.476573426573, 'slope beta');
  near(result.standardErrors[0], 0.0631618282, 'intercept HAC SE');
  near(result.standardErrors[1], 0.013112523572, 'slope HAC SE');
});

test('HAC golden: n=5 minimum sample, Bartlett lag 1 matches independent reference', () => {
  const result = fitHacRegression(Y_B, X_B, { bandwidth: 1 });
  assert.equal(result.valid, true);
  assert.equal(result.bandwidth, 1);
  near(result.standardErrors[0], 0.175119007154, 'intercept HAC SE');
  near(result.standardErrors[1], 0.093094933625, 'slope HAC SE');
});

test('HAC golden: n=8 lag clamp, requested lag 9 equals reference lag 2 (maxLag = min(n-2, floor(n/3)) = 2)', () => {
  const clamped = fitHacRegression(Y_C, X_C, { bandwidth: 9 });
  const explicit = fitHacRegression(Y_C, X_C, { bandwidth: 2 });
  assert.equal(clamped.valid, true);
  assert.equal(clamped.bandwidth, 2);
  near(clamped.standardErrors[0], 0.105620057271, 'clamped intercept SE');
  near(clamped.standardErrors[1], 0.024378757205, 'clamped slope SE');
  near(clamped.standardErrors[0], explicit.standardErrors[0], 'clamp equals explicit lag');
});

test('HAC golden: hc0Only lag-0 path matches independent HC0-with-correction reference', () => {
  const result = fitHacRegression(Y_A, X_A, { bandwidth: 0, hc0Only: true });
  assert.equal(result.valid, true);
  assert.equal(result.bandwidth, 0);
  near(result.standardErrors[0], 0.10930462878, 'HC0 intercept SE');
  near(result.standardErrors[1], 0.02009536295, 'HC0 slope SE');
});

test('HAC small sample: n=4 is rejected as insufficient (observations < 5)', () => {
  const result = fitHacRegression([1, 2, 3, 4], [[1, 0], [1, 1], [1, 2], [1, 3]], { bandwidth: 1 });
  assert.equal(result.valid, false);
  assert.equal(result.error, 'insufficient_sample_for_hac');
});

test('HAC small sample: n <= parameter count is rejected', () => {
  const result = fitHacRegression([1, 2, 3, 4, 5], [[1, 0, 0, 0, 0], [1, 1, 0, 0, 0], [1, 2, 0, 0, 0], [1, 3, 0, 0, 0], [1, 4, 1, 0, 0]], { bandwidth: 1 });
  assert.equal(result.valid, false);
  assert.equal(result.error, 'insufficient_sample_for_hac');
});

test('HAC small sample: negative bandwidth is rejected', () => {
  const result = fitHacRegression(Y_B, X_B, { bandwidth: -1 });
  assert.equal(result.valid, false);
  assert.equal(result.error, 'invalid_bandwidth');
});
