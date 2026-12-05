import dataclasses
import json
import random
import sys
import unittest
from pathlib import Path

SERVICE_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = Path(__file__).resolve().parents[3]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from app.pricing import (  # noqa: E402
    MIN_MONTHLY_FEE_INR,
    POLICY_GUARANTEE_CAP_INR,
    price_eligibility_offer,
)
from app.scoring import (  # noqa: E402
    EXCLUDED_PROTECTED_PROXY_ATTRIBUTES,
    CoSignerInput,
    EligibilityInput,
    evaluate_eligibility_v1,
)


class TestEligibilityScoringAndPricing(unittest.TestCase):
    def test_golden_file_cases(self) -> None:
        fixture_path = REPO_ROOT / "tests" / "fixtures" / "eligibility_golden.json"
        cases = json.loads(fixture_path.read_text(encoding="utf-8"))
        self.assertGreaterEqual(len(cases), 8)

        for case in cases:
            with self.subTest(case=case["name"]):
                raw_inp = case["input"]
                cosigner_raw = raw_inp.get("cosigner")
                cosigner = (
                    CoSignerInput(
                        kyc_verified=cosigner_raw["kyc_verified"],
                        net_monthly_income_inr=cosigner_raw["net_monthly_income_inr"],
                        bureau_score=cosigner_raw["bureau_score"],
                        relation=cosigner_raw["relation"],
                    )
                    if cosigner_raw
                    else None
                )
                result = evaluate_eligibility_v1(
                    EligibilityInput(
                        monthly_rent_inr=raw_inp["monthly_rent_inr"],
                        requested_coverage_months=raw_inp["requested_coverage_months"],
                        kyc_verified=raw_inp["kyc_verified"],
                        net_monthly_income_inr=raw_inp["net_monthly_income_inr"],
                        cashflow_stability_months=raw_inp["cashflow_stability_months"],
                        nach_or_cheque_bounces_6m=raw_inp["nach_or_cheque_bounces_6m"],
                        bureau_score=raw_inp["bureau_score"],
                        is_student_or_new_migrant=raw_inp.get("is_student_or_new_migrant", False),
                        cosigner=cosigner,
                    )
                )
                expected = case["expected"]
                self.assertEqual(result["decision"], expected["decision"])
                self.assertEqual(result["guarantee_limit_inr"], expected["guarantee_limit_inr"])
                self.assertEqual(result["monthly_fee_inr"], expected["monthly_fee_inr"])
                self.assertEqual(result["bureau_band"], expected["bureau_band"])
                self.assertGreaterEqual(len(result["reasons"]), 1)
                self.assertTrue(result["fairness_audit"]["requires_counsel_review"])

    def test_property_based_pricing_invariants(self) -> None:
        rng = random.Random(20261205)
        bands = ["prime", "standard", "cosigner_thin", "unknown_band"]
        for _ in range(250):
            rent = rng.randint(-5000, 300000)
            months = rng.randint(-2, 24)
            band = rng.choice(bands)
            approved = rng.choice([True, False])
            quote = price_eligibility_offer(rent, months, band, approved)

            self.assertGreaterEqual(quote.monthly_fee_inr, 0)
            self.assertGreaterEqual(quote.annual_fee_inr, 0)
            self.assertGreaterEqual(quote.guarantee_limit_inr, 0)
            self.assertLessEqual(quote.guarantee_limit_inr, POLICY_GUARANTEE_CAP_INR)

            if not approved or rent <= 0 or months <= 0:
                self.assertEqual(quote.guarantee_limit_inr, 0)
                self.assertEqual(quote.monthly_fee_inr, 0)
            else:
                self.assertGreaterEqual(quote.monthly_fee_inr, MIN_MONTHLY_FEE_INR)

    def test_every_decline_has_human_readable_reason(self) -> None:
        rng = random.Random(9911)
        for _ in range(150):
            score = rng.choice([None, 0, 520, 630, 690, 775])
            cosigner = (
                CoSignerInput(
                    kyc_verified=rng.choice([True, False]),
                    net_monthly_income_inr=rng.randint(0, 150000),
                    bureau_score=rng.randint(550, 820),
                    relation="parent",
                )
                if rng.choice([True, False])
                else None
            )
            res = evaluate_eligibility_v1(
                EligibilityInput(
                    monthly_rent_inr=rng.randint(1000, 120000),
                    requested_coverage_months=rng.randint(1, 12),
                    kyc_verified=rng.choice([True, False]),
                    net_monthly_income_inr=rng.randint(0, 200000),
                    cashflow_stability_months=rng.randint(0, 24),
                    nach_or_cheque_bounces_6m=rng.randint(0, 4),
                    bureau_score=score,
                    is_student_or_new_migrant=rng.choice([True, False]),
                    cosigner=cosigner,
                )
            )
            self.assertIn(res["decision"], ("approved", "declined", "cosigner_required"))
            self.assertGreaterEqual(res["monthly_fee_inr"], 0)
            self.assertLessEqual(res["guarantee_limit_inr"], POLICY_GUARANTEE_CAP_INR)
            if res["decision"] in ("declined", "cosigner_required"):
                self.assertGreaterEqual(len(res["reasons"]), 1)
                self.assertTrue(all(isinstance(r, str) and len(r) > 10 for r in res["reasons"]))

    def test_protected_proxy_attributes_excluded_from_schema(self) -> None:
        input_fields = {f.name for f in dataclasses.fields(EligibilityInput)}
        cosigner_fields = {f.name for f in dataclasses.fields(CoSignerInput)}
        for attr in EXCLUDED_PROTECTED_PROXY_ATTRIBUTES:
            self.assertNotIn(attr, input_fields)
            self.assertNotIn(attr, cosigner_fields)


if __name__ == "__main__":
    unittest.main()
