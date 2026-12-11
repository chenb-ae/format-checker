from fastapi import APIRouter
from typing import List, Dict, Any
from backend.app.services.preset_service import preset_service

router = APIRouter(prefix="/presets", tags=["Presets"])

@router.get("", response_model=List[Dict[str, Any]], summary="Lấy danh sách các mẫu quy định của các khoa/viện")
def list_presets():
    return preset_service.list_presets()
