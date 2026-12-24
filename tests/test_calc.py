import json
import re
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


class TestParttimePay(unittest.TestCase):
    def test_rates_json_official_figures(self):
        data = json.loads((ROOT / "data" / "rates.json").read_text(encoding="utf-8"))
        y26 = data["years"]["2026"]
        y27 = data["years"]["2027"]

        self.assertEqual(y26["minWageHourly"], 10320)
        self.assertEqual(y26["minWageMonthly209"], 2156880)
        self.assertAlmostEqual(y26["pensionWorkerRate"], 0.0475)
        self.assertAlmostEqual(y26["healthWorkerRate"], 0.03595)
        self.assertAlmostEqual(y26["ltcOfHealthRate"], 0.1314)
        self.assertAlmostEqual(y26["eiWorkerRate"], 0.009)

        self.assertEqual(y27["minWageHourly"], 10700)
        self.assertEqual(y27["minWageMonthly209"], 2236300)
        self.assertAlmostEqual(y27["pensionWorkerRate"], 0.05)
        self.assertAlmostEqual(y27["healthWorkerRate"], 0.03595)
        self.assertAlmostEqual(y27["ltcOfHealthRate"], 0.1390)
        self.assertAlmostEqual(y27["eiWorkerRate"], 0.009)
        self.assertAlmostEqual(y27["eiProposedWorkerRate"], 0.01)
        self.assertEqual(y27["pensionFloor"], 410000)
        self.assertEqual(y27["pensionCap"], 6590000)
        self.assertAlmostEqual(y26["freelanceTaxRate"], 0.033)
        self.assertAlmostEqual(y27["freelanceTaxRate"], 0.022)

    def test_html_seo_and_safety(self):
        html = (ROOT / "index.html").read_text(encoding="utf-8")
        self.assertIn('href="/pay/styles.css"', html)
        self.assertIn('src="/pay/app.js"', html)
        self.assertIn('rel="canonical" href="https://studyroom.im/pay"', html)
        self.assertNotIn("adsbygoogle", html)
        self.assertNotIn("pagead2.googlesyndication.com", html)

        m = re.search(r'<script type="application/ld\+json">(.*?)</script>', html, re.S)
        self.assertIsNotNone(m)
        ld = json.loads(m.group(1))
        types = {node["@type"] for node in ld["@graph"]}
        self.assertIn("WebApplication", types)
        self.assertIn("FAQPage", types)

        self.assertTrue((ROOT / "sitemap.xml").exists())
        self.assertTrue((ROOT / "robots.txt").exists())

    def test_js_calculation_engine_via_node(self):
        script = r"""
const fs = require('fs');
const { calcYear } = require('./app.js');
const rates = JSON.parse(fs.readFileSync('./data/rates.json', 'utf8'));
const assert = require('assert');

// 1) 주 40시간 풀타임 2026 & 2027 최저임금 월 환산액 (209h)
const full26 = calcYear({
  hourlyWage: 10320, dailyHours: 8, daysPerWeek: 5, monthCalcMode: 'avg',
  mealAllowance: 0, contractType: 'insurance4', includeWeeklyHoliday: true,
  probation90: false, includeEiProposal: false, includeIncomeTax: false,
  includeSeverance: false, forceParttimeIns: false, eiStabRate: 0.0025, industrialRate: 0.007
}, '2026', rates);
assert.strictEqual(full26.totalMonthlyHours, 209);
assert.strictEqual(full26.grossPay, 2156880);
assert.strictEqual(full26.eligibleWeeklyHoliday, true);
assert.strictEqual(full26.isShortTimeExempt, false);

const full27 = calcYear({
  hourlyWage: 10700, dailyHours: 8, daysPerWeek: 5, monthCalcMode: 'avg',
  mealAllowance: 0, contractType: 'insurance4', includeWeeklyHoliday: true,
  probation90: false, includeEiProposal: false, includeIncomeTax: false,
  includeSeverance: false, forceParttimeIns: false, eiStabRate: 0.0025, industrialRate: 0.007
}, '2027', rates);
assert.strictEqual(full27.totalMonthlyHours, 209);
assert.strictEqual(full27.grossPay, 2236300);

// 2) 주 15시간 (월 79h) = 815,280원 (2026)
const p15 = calcYear({
  hourlyWage: 10320, dailyHours: 5, daysPerWeek: 3, monthCalcMode: 'avg',
  mealAllowance: 0, contractType: 'insurance4', includeWeeklyHoliday: true,
  probation90: false, includeEiProposal: false, includeIncomeTax: false,
  includeSeverance: false, forceParttimeIns: false, eiStabRate: 0.0025, industrialRate: 0.007
}, '2026', rates);
assert.strictEqual(p15.weeklyWorkHours, 15);
assert.strictEqual(p15.totalMonthlyHours, 79);
assert.strictEqual(p15.grossPay, 815280);
assert.strictEqual(p15.weeklyHolidayPay, 30960);

// 3) 주 14시간 초단시간: 주휴 없음, 국민연금/건보 제외, 고용/산재 적용
const p14 = calcYear({
  hourlyWage: 10700, dailyHours: 3.5, daysPerWeek: 4, monthCalcMode: 'avg',
  mealAllowance: 0, contractType: 'insurance4', includeWeeklyHoliday: true,
  probation90: false, includeEiProposal: false, includeIncomeTax: false,
  includeSeverance: false, forceParttimeIns: false, eiStabRate: 0.0025, industrialRate: 0.007
}, '2027', rates);
assert.strictEqual(p14.eligibleWeeklyHoliday, false);
assert.strictEqual(p14.holidayMonthly, 0);
assert.strictEqual(p14.isShortTimeExempt, true);
assert.strictEqual(p14.workerPension, 0);
assert.strictEqual(p14.workerHealth, 0);
assert(p14.workerEi > 0);
assert(p14.employerIndustrial > 0);

// 4) 동일 시급 2026 vs 2027 4대보험 인상 (국민연금 + 장기요양)
const same26 = calcYear({
  hourlyWage: 11000, dailyHours: 8, daysPerWeek: 5, monthCalcMode: 'avg',
  mealAllowance: 0, contractType: 'insurance4', includeWeeklyHoliday: true,
  probation90: false, includeEiProposal: false, includeIncomeTax: false,
  includeSeverance: false, forceParttimeIns: false, eiStabRate: 0.0025, industrialRate: 0.007
}, '2026', rates);
const same27 = calcYear({
  hourlyWage: 11000, dailyHours: 8, daysPerWeek: 5, monthCalcMode: 'avg',
  mealAllowance: 0, contractType: 'insurance4', includeWeeklyHoliday: true,
  probation90: false, includeEiProposal: false, includeIncomeTax: false,
  includeSeverance: false, forceParttimeIns: false, eiStabRate: 0.0025, industrialRate: 0.007
}, '2027', rates);
assert(same27.workerPension > same26.workerPension);
assert.strictEqual(same27.workerHealth, same26.workerHealth);
assert(same27.workerLtc > same26.workerLtc);
assert.strictEqual(same27.workerEi, same26.workerEi);

// 5) 고용보험 정부안 토글 (0.9% -> 1.0%)
const eiProp = calcYear({
  hourlyWage: 11000, dailyHours: 8, daysPerWeek: 5, monthCalcMode: 'avg',
  mealAllowance: 0, contractType: 'insurance4', includeWeeklyHoliday: true,
  probation90: false, includeEiProposal: true, includeIncomeTax: false,
  includeSeverance: false, forceParttimeIns: false, eiStabRate: 0.0025, industrialRate: 0.007
}, '2027', rates);
assert(eiProp.workerEi > same27.workerEi);

// 6) 국민연금 상한 캡 659만원
const highPay = calcYear({
  hourlyWage: 50000, dailyHours: 8, daysPerWeek: 5, monthCalcMode: 'avg',
  mealAllowance: 0, contractType: 'insurance4', includeWeeklyHoliday: true,
  probation90: false, includeEiProposal: false, includeIncomeTax: false,
  includeSeverance: false, forceParttimeIns: false, eiStabRate: 0.0025, industrialRate: 0.007
}, '2027', rates);
assert.strictEqual(highPay.workerPension, Math.floor(6590000 * 0.05 / 10) * 10);

// 7) 인적용역 원천징수: 2026년 3.3% vs 2027년 2.2% 인하 (2027.1.1 지급분부터) & 퇴직금 적립
const fl26 = calcYear({
  hourlyWage: 10000, dailyHours: 5, daysPerWeek: 5, monthCalcMode: '4w',
  mealAllowance: 0, contractType: 'freelance33', includeWeeklyHoliday: false,
  probation90: false, includeEiProposal: false, includeIncomeTax: false,
  includeSeverance: true, forceParttimeIns: false, eiStabRate: 0.0025, industrialRate: 0.007
}, '2026', rates);
assert.strictEqual(fl26.grossPay, 1000000);
assert.strictEqual(fl26.freelanceTax, 33000);
assert.strictEqual(fl26.netPay, 967000);
assert.strictEqual(fl26.totalEmployerIns, 0);

const fl27 = calcYear({
  hourlyWage: 10000, dailyHours: 5, daysPerWeek: 5, monthCalcMode: '4w',
  mealAllowance: 0, contractType: 'freelance33', includeWeeklyHoliday: false,
  probation90: false, includeEiProposal: false, includeIncomeTax: false,
  includeSeverance: true, forceParttimeIns: false, eiStabRate: 0.0025, industrialRate: 0.007
}, '2027', rates);
assert.strictEqual(fl27.grossPay, 1000000);
assert.strictEqual(fl27.freelanceTax, 22000);
assert.strictEqual(fl27.netPay, 978000);
assert.strictEqual(fl27.totalEmployerIns, 0);
assert.strictEqual(fl27.severanceReserve, Math.round(1000000 / 12));

console.log('ALL NODE ASSERTIONS PASSED');
"""
        proc = subprocess.run(
            ["node", "-e", script],
            cwd=str(ROOT),
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(proc.returncode, 0, msg=f"STDOUT: {proc.stdout}\nSTDERR: {proc.stderr}")
        self.assertIn("ALL NODE ASSERTIONS PASSED", proc.stdout)


if __name__ == "__main__":
    unittest.main()
