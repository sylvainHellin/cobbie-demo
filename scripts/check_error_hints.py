"""In-process checks of the kernel's compact tracebacks and attribute hints (no LLM, no server).

1. A guessed IFC attribute (`RelatingElement` on IfcRelVoidsElement) prints a
   short traceback with the cell line, the error, a "Did you mean" and the
   entity's attributes and inverse attributes.
2. A wrong attribute on a plain Python object lists close matches.
3. An error raised inside a library names the library frame, without
   IPython's context listing of library source.
4. A cell without error prints no traceback, and the kernel keeps working
   after an error.

Run: uv run python scripts/check_error_hints.py
"""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from backend.app import _preamble  # noqa: E402
from backend.interpreter import JupyterInterpreter  # noqa: E402

SAMPLE = ROOT / "samples" / "duplex_arc.ifc"


def main() -> None:
    interp = JupyterInterpreter(preamble=_preamble(SAMPLE))
    try:
        out = interp.run(
            "d = model.by_type('IfcDoor')[0]\n"
            "o = d.FillsVoids[0].RelatingOpeningElement\n"
            "print(o.VoidsElements[0].RelatingElement)\n"
        )
        assert "line 3: print(o.VoidsElements[0].RelatingElement)" in out, out
        assert "AttributeError: entity instance of type 'IFC2X3.IfcRelVoidsElement'" in out, out
        assert "RelatingBuildingElement" in out.split("Did you mean: ")[1].splitlines()[0], out
        assert "IfcRelVoidsElement attributes: GlobalId, OwnerHistory, Name, Description, RelatingBuildingElement, RelatedOpeningElement." in out, out
        assert "entity_instance.py" not in out and "----> " not in out, out
        print("ok  IFC attribute: compact traceback, close match and attribute list")

        out = interp.run("d = model.by_type('IfcDoor')[0]\nd.OverallWidht\n")
        assert "Did you mean: OverallWidth" in out, out
        assert "IfcDoor inverse attributes:" in out and "FillsVoids" in out, out
        print("ok  IFC attribute typo: OverallWidth suggested, inverse attributes listed")

        out = interp.run("import collections\nc = collections.Counter('abc')\nc.most_comon(1)\n")
        assert "most_common" in out, out
        print("ok  plain object: close match")

        out = interp.run("import json\njson.loads('{bad')\n")
        assert "line 2: json.loads('{bad')" in out, out
        assert "raised in json/decoder.py:" in out, out
        assert "JSONDecodeError" in out, out
        assert len(out.splitlines()) <= 6, out
        print("ok  library error: cell line plus raising frame, at most 6 lines")

        out = interp.run("try:\n    {}['x']\nexcept KeyError as e:\n    raise ValueError('wrapped') from e\n")
        assert "Caused by: KeyError: 'x'" in out and "ValueError: wrapped" in out, out
        print("ok  chained error: the cause is shown")

        out = interp.run("x = = 1\n")
        assert "SyntaxError" in out and "raised in" not in out, out
        print("ok  syntax error: no IPython frame")

        out = interp.run("d = model.by_type('IfcDoor')[0]\nd.is_A('IfcDoor')\n")
        assert "Did you mean: is_a" in out, out
        print("ok  entity method typo: is_a suggested")

        out = interp.run(
            "import ifcopenshell.geom, ifcopenshell.util.shape\n"
            "s = ifcopenshell.geom.settings(); s.set('use-world-coords', True)\n"
            "elem = model.by_type('IfcDoor')[0]\n"
            "shape = ifcopenshell.geom.create_shape(s, elem); verts = ifcopenshell.util.shape.get_vertices(shape.geometry)\n"
            "print(verts.shape[0] > 0)\n"
        )
        assert out.strip() == "True", out
        print("ok  prompt's vertex recipe returns vertices")

        out = interp.run("print(len(model.by_type('IfcDoor')))\n")
        assert out.strip() == "14" and "Traceback" not in out, out
        print("ok  kernel keeps working after errors")
    finally:
        interp.shutdown()
    print("all error-hint checks passed")


if __name__ == "__main__":
    main()
