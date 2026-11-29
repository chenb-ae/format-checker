import json
from pathlib import Path
from typing import Dict, List, Any, Optional
from backend.app.schemas.rule_schema import InspectionRuleConfig

PRESETS_DIR = Path(__file__).resolve().parent.parent / "presets"

class PresetService:
    """Manages loading, retrieving, and merging inspection rule presets."""

    def __init__(self, presets_dir: Path = PRESETS_DIR):
        self.presets_dir = presets_dir
        self._presets: Dict[str, InspectionRuleConfig] = {}
        self.reload_presets()

    def reload_presets(self) -> None:
        """Scan preset directory and load all valid preset JSON files."""
        self._presets.clear()
        if not self.presets_dir.exists():
            return

        for file_path in self.presets_dir.glob("*.json"):
            try:
                with open(file_path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                    config = InspectionRuleConfig(**data)
                    self._presets[config.id] = config
            except Exception as e:
                print(f"[PresetService] Failed to load preset from {file_path.name}: {e}")

    def list_presets(self) -> List[Dict[str, Any]]:
        """Return preset summary list with core formatting specs for client picker."""
        return [
            {
                "id": p.id,
                "name": p.name,
                "description": p.description,
                "faculty": p.faculty,
                "paper_size": p.paper_size,
                "citation_style": p.citation.style,
                "page_margin": p.page_margin.model_dump(),
                "body_text": p.body_text.model_dump(),
                "headings": [h.model_dump() for h in p.headings]
            }
            for p in self._presets.values()
        ]

    def get_preset(self, preset_id: str) -> Optional[InspectionRuleConfig]:
        """Fetch a specific preset by its identifier."""
        return self._presets.get(preset_id)

    @staticmethod
    def _deep_merge(target: dict, source: dict) -> dict:
        """Recursively merge source dictionary values into target dictionary."""
        for key, value in source.items():
            if isinstance(value, dict) and key in target and isinstance(target[key], dict):
                target[key] = PresetService._deep_merge(target[key], value)
            elif value is not None:
                target[key] = value
        return target

    def resolve_config(self, preset_id: str, overrides: Optional[Dict[str, Any]] = None) -> InspectionRuleConfig:
        """Resolve preset configuration with optional user-supplied override parameters."""
        base_preset = self.get_preset(preset_id)
        if not base_preset:
            raise ValueError(f"Preset configuration not found: {preset_id}")

        if not overrides:
            return base_preset

        base_dict = base_preset.model_dump()
        merged_dict = self._deep_merge(base_dict, overrides)
        return InspectionRuleConfig(**merged_dict)

preset_service = PresetService()
