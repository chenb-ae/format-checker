import json
import logging
from pathlib import Path
from typing import Dict, List, Any, Optional
from backend.app.schemas.rule_schema import InspectionRuleConfig

logger = logging.getLogger(__name__)
PRESETS_DIR = Path(__file__).resolve().parent.parent / "presets"


class PresetNotFoundError(LookupError):
    """raised when a requested preset_id does not exist"""

class PresetService:
    """load, retrieve, and merge inspection rule presets"""

    def __init__(self, presets_dir: Path = PRESETS_DIR):
        self.presets_dir = presets_dir
        self._presets: Dict[str, InspectionRuleConfig] = {}
        self.reload_presets()

    def reload_presets(self) -> None:
        self._presets.clear()
        if not self.presets_dir.exists():
            return

        for file_path in sorted(self.presets_dir.glob("*.json")):
            try:
                with open(file_path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                    config = InspectionRuleConfig(**data)
                    self._presets[config.id] = config
            except Exception as e:
                logger.warning("Failed to load preset from %s: %s", file_path.name, e)

    def list_presets(self) -> List[Dict[str, Any]]:
        return [
            {
                "id": p.id,
                "name": p.name,
                "description": p.description,
                "faculty": p.faculty,
                "paper_size": p.paper_size,
                "orientation": p.orientation,
                "require_chapter_new_page": p.require_chapter_new_page,
                "require_page_numbering": p.require_page_numbering,
                "citation_style": p.citation.style,
                "page_margin": p.page_margin.model_dump(),
                "body_text": p.body_text.model_dump(),
                "headings": [h.model_dump() for h in p.headings],
                "caption": p.caption.model_dump()
            }
            for p in self._presets.values()
        ]

    def get_preset(self, preset_id: str) -> Optional[InspectionRuleConfig]:
        return self._presets.get(preset_id)

    @staticmethod
    def _deep_merge(target: dict, source: dict) -> dict:
        for key, value in source.items():
            if isinstance(value, dict) and key in target and isinstance(target[key], dict):
                target[key] = PresetService._deep_merge(target[key], value)
            elif value is not None:
                target[key] = value
        return target

    def resolve_config(self, preset_id: str, overrides: Optional[Dict[str, Any]] = None) -> InspectionRuleConfig:
        base_preset = self.get_preset(preset_id)
        if not base_preset:
            raise PresetNotFoundError(f"Preset configuration not found: {preset_id}")

        if not overrides:
            return base_preset

        base_dict = base_preset.model_dump()
        merged_dict = self._deep_merge(base_dict, overrides)
        return InspectionRuleConfig(**merged_dict)

preset_service = PresetService()
