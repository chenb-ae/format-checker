from fastapi import APIRouter, HTTPException
from typing import List, Dict, Any
from backend.app.services.preset_service import preset_service
from backend.app.schemas.rule_schema import InspectionRuleConfig

router = APIRouter(prefix="/presets", tags=["Presets"])

@router.get("", response_model=List[Dict[str, Any]], summary="Lấy danh sách các mẫu quy định của các khoa/viện")
def list_presets():
    return preset_service.list_presets()

@router.get("/{preset_id}", response_model=InspectionRuleConfig, summary="Lấy chi tiết toàn bộ thông số của một preset")
def get_preset_detail(preset_id: str):
    preset = preset_service.get_preset(preset_id)
    if not preset:
        raise HTTPException(status_code=404, detail=f"Không tìm thấy preset với ID '{preset_id}'")
    return preset
