from typing import Optional
from fastapi import FastAPI
from pydantic import BaseModel, Field
from .scoring import CoSignerInput, EligibilityInput, evaluate_eligibility_v1

app = FastAPI(title="Zero Deposit Scoring Service v1", version="1.0.0")


class CoSignerPayload(BaseModel):
    kyc_verified: bool
    net_monthly_income_inr: int = Field(ge=0)
    bureau_score: int = Field(ge=0, le=900)
    relation: str = "parent"


class ScoreRequest(BaseModel):
    monthly_rent_inr: int = Field(gt=0)
    requested_coverage_months: int = Field(ge=2, le=10)
    kyc_verified: bool
    net_monthly_income_inr: int = Field(ge=0)
    cashflow_stability_months: int = Field(ge=0)
    nach_or_cheque_bounces_6m: int = Field(ge=0)
    bureau_score: Optional[int] = Field(default=None, ge=-1, le=900)
    is_student_or_new_migrant: bool = False
    cosigner: Optional[CoSignerPayload] = None


@app.get("/health")
def health() -> dict:
    return {"ok": True, "engine": "rule-based-v1"}


@app.post("/v1/score")
def score(req: ScoreRequest) -> dict:
    cosigner = (
        CoSignerInput(
            kyc_verified=req.cosigner.kyc_verified,
            net_monthly_income_inr=req.cosigner.net_monthly_income_inr,
            bureau_score=req.cosigner.bureau_score,
            relation=req.cosigner.relation,
        )
        if req.cosigner
        else None
    )
    return evaluate_eligibility_v1(
        EligibilityInput(
            monthly_rent_inr=req.monthly_rent_inr,
            requested_coverage_months=req.requested_coverage_months,
            kyc_verified=req.kyc_verified,
            net_monthly_income_inr=req.net_monthly_income_inr,
            cashflow_stability_months=req.cashflow_stability_months,
            nach_or_cheque_bounces_6m=req.nach_or_cheque_bounces_6m,
            bureau_score=req.bureau_score,
            is_student_or_new_migrant=req.is_student_or_new_migrant,
            cosigner=cosigner,
        )
    )
