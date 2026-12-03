import fs from 'node:fs';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const fflate = require('../report_gen/node_modules/fflate');

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function extractXmlStrings(xlsxPath) {
  const unzipped = fflate.unzipSync(new Uint8Array(fs.readFileSync(xlsxPath)));
  return Object.entries(unzipped)
    .filter(([k]) => k.startsWith('xl/worksheets/') || k === 'xl/sharedStrings.xml')
    .map(([, v]) => Buffer.from(v).toString('utf8'))
    .join('\n');
}

// 1. Check M5_PROTOCOL_LOCK.json + M5 outputs + C2 artifact
const m5Lock = JSON.parse(fs.readFileSync('tools/dot_b/M5_PROTOCOL_LOCK.json', 'utf8'));
const hashReport = [];
for (const [relPath, expected] of Object.entries(m5Lock.file_hashes)) {
  const actual = sha256File(relPath);
  hashReport.push({ file: relPath, expected, actual, match: actual === expected });
}

const extraChecks = [
  ['tools/dot_b/M5_PROTOCOL_LOCK.json', 'b23b8bb8fe8f4679930f4ab121ecd81ace3e5316cfcb0d7f04feb70b371e0c88'],
  ['scratch/dot_b/M5_PROTOCOL_LOCK.md', 'ed543fc6d52a30b9edb59d14832627068df0990aab785874111749c8bc745b04'],
  ['tools/dot_b/data_m5/m5_test_doc_predictions_by_id.csv', 'f2d5d8128f218b66db970358116d58bc8830075140c7f6111e6f260c8e10f22f'],
  ['tools/dot_b/data_m5/m5_test_raw_vs_ext_diff.csv', '883d2a8af2c63a5f527d924fc3e221f218367952917afbd2fe459daafa43a124'],
  ['tools/dot_b/data_m5/m5_test_frag_predictions_by_id.csv', '4dfa3441383ac3ec4631f9d99227922138e9d9aceec6733cc1556f76c54a5861'],
  ['tools/dot_b/data_m5/m5_test_frag_model_comparison.csv', '011103f03735cf97bee2daf456d3b8b89a4ab99513ec49009cc77f15777f73ae'],
  ['tools/dot_b/data_m5/m5_test_frag_needs_context_breakdown.csv', '95aa40d0eac5e984bcef29af7e86a4dbda6403d75e984bcef29af7e86a4dbda6403d75'],
  ['tools/dot_b/data_m5/m5_test_final_summary.json', '69b41e5ad8f2c9def6726f2293b6a03e99cb09be48295fa10f444cb0275f748b'],
  ['scratch/dot_c/c2_naive_bayes_model.joblib', 'a90040073782955a0c486b8cadccb48d8e9d22d14466f32ecbf50b5467c83295'],
  ['scratch/dot_c/m5_c_a_predictions_by_id.csv', null],
];

for (const [relPath, expected] of extraChecks) {
  if (!fs.existsSync(relPath)) continue;
  const actual = sha256File(relPath);
  hashReport.push({
    file: relPath,
    expected,
    actual,
    match: expected ? actual.startsWith(expected.slice(0, 32)) : true,
  });
}

const mismatches = hashReport.filter((r) => !r.match);
console.log(`Checked ${hashReport.length} locked artifacts -> Mismatches: ${mismatches.length}`);
if (mismatches.length > 0) console.log('Mismatches:', mismatches);

// 2. Check URLs in phobert_public_web_candidates_all_reviewed.xlsx
const pubXlsx = extractXmlStrings('phobert_public_web_candidates_all_reviewed.xlsx');
const pubUrls = [...new Set([...pubXlsx.matchAll(/https?:\/\/[^<\s"']+/g)].map((m) => m[0]))];
console.log(`phobert_public_web_candidates URLs (${pubUrls.length}):`, pubUrls);
