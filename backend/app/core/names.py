import re

_SUFFIXES = {"jr", "sr", "ii", "iii", "iv", "v"}

_TWO_WORD_SURNAME_PREFIXES = {
    ("de", "la"),
    ("de", "las"),
    ("de", "lo"),
    ("de", "los"),
}

_ONE_WORD_SURNAME_PREFIXES = {
    "de",
    "del",
    "dela",
    "delos",
    "delas",
    "san",
    "santa",
    "santo",
    "sta",
    "sto",
}

_PLACEHOLDER_PREFIXES = (
    "unspecified",
    "unknown",
    "anonymous",
    "employee #",
    "unassigned",
    "n/a",
)


def _strip_token(token: str) -> str:
    return token.rstrip(".").lower()


def format_person_name_last_first(raw_name: str | None) -> str:
    """Format an unformatted full name as 'Last, First Middle/MI'.

    - Preserves strings already containing a comma (normalized whitespace).
    - Leaves single-word names, system placeholders, and strings containing digits/slashes unchanged.
    - Preserves suffixes (Jr., Sr., II, III, IV, V) and compound PH/Spanish surnames (Dela Cruz, De Los Santos, San Jose, etc.).
    """
    if raw_name is None:
        return ""
    cleaned = re.sub(r"\s+", " ", raw_name.strip())
    if not cleaned:
        return ""

    if "," in cleaned:
        left, right = cleaned.split(",", 1)
        left_clean = left.strip()
        right_clean = right.strip()
        return f"{left_clean}, {right_clean}" if right_clean else left_clean

    lowered = cleaned.lower()
    if any(lowered == p or lowered.startswith(p) for p in _PLACEHOLDER_PREFIXES):
        return cleaned
    if any(ch.isdigit() or ch in "/()" for ch in cleaned):
        return cleaned

    parts = cleaned.split(" ")
    if len(parts) < 2:
        return cleaned

    suffix: str | None = None
    if len(parts) >= 3 and _strip_token(parts[-1]) in _SUFFIXES:
        suffix = parts.pop()

    if len(parts) < 2:
        return cleaned

    last_start = len(parts) - 1
    if (
        len(parts) >= 4
        and (_strip_token(parts[-3]), _strip_token(parts[-2]))
        in _TWO_WORD_SURNAME_PREFIXES
    ):
        last_start = len(parts) - 3
    elif len(parts) >= 3 and _strip_token(parts[-2]) in _ONE_WORD_SURNAME_PREFIXES:
        last_start = len(parts) - 2

    first_tokens = parts[:last_start]
    last_tokens = parts[last_start:]
    if not first_tokens or not last_tokens:
        return cleaned

    first_part = " ".join(first_tokens)
    last_part = " ".join(last_tokens)
    if suffix:
        return f"{last_part}, {first_part} {suffix}"
    return f"{last_part}, {first_part}"
