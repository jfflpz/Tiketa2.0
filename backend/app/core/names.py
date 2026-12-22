import re
from difflib import SequenceMatcher
from uuid import UUID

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
    "it administrator",
    "it operations supervisor",
    "junior it intern",
    "system administrator",
    "general it pool",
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


_GENERIC_ROLE_PLACEHOLDERS = {
    "unspecified",
    "admin",
    "it",
    "it staff",
    "it support",
    "staff",
    "unknown",
    "n/a",
    "na",
    "none",
    "general it pool",
    "anonymous",
    "cashier",
    "teller",
    "guard",
    "security",
    "crew",
    "bus crew",
    "driver",
    "conductor",
    "ops",
    "operations",
    "accounting",
    "dispatcher",
    "collector",
}


def is_generic_placeholder_name(raw_name: str | None) -> bool:
    """Return True for blank, placeholder, or role-only labels that are not specific people."""
    if raw_name is None:
        return True
    cleaned = re.sub(r"[\s_]+", " ", raw_name.strip()).casefold()
    if len(cleaned) < 2:
        return True
    if cleaned in _GENERIC_ROLE_PLACEHOLDERS:
        return True
    return any(
        cleaned == prefix or cleaned.startswith(prefix)
        for prefix in _PLACEHOLDER_PREFIXES
    )


def normalize_person_name_key(raw_name: str | None) -> str:
    """Normalize a person's formatted name into a comparison key."""
    formatted = format_person_name_last_first(raw_name)
    return re.sub(r"[\s]+", " ", formatted.strip()).casefold()


def _extract_tokens(raw_name: str | None) -> tuple[list[str], str, str]:
    """Return (meaningful alpha tokens, surname if comma-formatted, first token)."""
    formatted = format_person_name_last_first(raw_name)
    if "," in formatted:
        surname_part, rest_part = [p.strip() for p in formatted.split(",", 1)]
    else:
        surname_part, rest_part = "", formatted.strip()
    alpha_tokens = [
        tok
        for tok in re.findall(r"[a-z]+", formatted.casefold())
        if len(tok) >= 1 and tok not in _SUFFIXES
    ]
    surname_clean = " ".join(re.findall(r"[a-z]+", surname_part.casefold()))
    first_given = (re.findall(r"[a-z]+", rest_part.casefold()) or [""])[0]
    return alpha_tokens, surname_clean, first_given


NameFeatures = tuple[
    str,  # normalized key
    bool,  # is_placeholder
    frozenset[str],  # alpha tokens with len >= 2
    str,  # surname_clean
    str,  # first_given
    tuple[str, ...],  # sorted alpha tokens (all non-suffix tokens)
    str,  # sorted alpha tokens joined with single space
]


def precompute_name_features(raw_name: str | None) -> NameFeatures:
    """Precompute normalized name fields once for fast duplicate pair matching."""
    formatted = format_person_name_last_first(raw_name)
    norm = re.sub(r"[\s]+", " ", formatted.strip()).casefold()
    placeholder = is_generic_placeholder_name(raw_name)
    if not norm or placeholder:
        return (norm, True, frozenset(), "", "", (), "")
    if "," in formatted:
        surname_part, rest_part = [p.strip() for p in formatted.split(",", 1)]
    else:
        surname_part, rest_part = "", formatted.strip()
    alpha_tokens = [
        tok
        for tok in re.findall(r"[a-z]+", formatted.casefold())
        if len(tok) >= 1 and tok not in _SUFFIXES
    ]
    sorted_tokens = tuple(sorted(alpha_tokens))
    token_set = frozenset(t for t in alpha_tokens if len(t) >= 2)
    surname_clean = " ".join(re.findall(r"[a-z]+", surname_part.casefold()))
    first_given = (re.findall(r"[a-z]+", rest_part.casefold()) or [""])[0]
    return (
        norm,
        False,
        token_set,
        surname_clean,
        first_given,
        sorted_tokens,
        " ".join(sorted_tokens),
    )


def _length_upper_bound(len_a: int, len_b: int) -> float:
    total = len_a + len_b
    return (2.0 * min(len_a, len_b) / total) if total else 0.0


def classify_duplicate_features(
    feat_a: NameFeatures,
    feat_b: NameFeatures,
    *,
    location_id_a: UUID | None = None,
    location_id_b: UUID | None = None,
    department_id_a: UUID | None = None,
    department_id_b: UUID | None = None,
) -> tuple[str, int] | None:
    """Classify two precomputed name feature tuples as possible duplicates."""
    norm_a, placeholder_a, set_a, surname_a, first_a, sorted_a, sorted_str_a = feat_a
    norm_b, placeholder_b, set_b, surname_b, first_b, sorted_b, sorted_str_b = feat_b
    if not norm_a or not norm_b or placeholder_a or placeholder_b:
        return None

    same_loc = bool(location_id_a and location_id_a == location_id_b)
    same_dept = bool(department_id_a and department_id_a == department_id_b)
    scope_bonus = (12 if same_loc else 0) + (8 if same_dept else 0)

    def _with_scope(reason: str, base_score: int) -> tuple[str, int]:
        if same_loc and same_dept:
            return (f"{reason} (Same Hub & Dept)", min(100, base_score + scope_bonus))
        if same_loc:
            return (f"{reason} (Same Hub)", min(100, base_score + scope_bonus))
        if same_dept:
            return (f"{reason} (Same Dept)", min(100, base_score + scope_bonus))
        return (reason, base_score)

    if norm_a == norm_b:
        return _with_scope("Exact normalized name match", 88)

    if not sorted_a or not sorted_b:
        return None

    # Reordered exact token match ("Ipsioco, Olga" vs "Olga, Ipsioco")
    if sorted_a == sorted_b:
        return _with_scope("Reversed / reordered name match", 84)

    # Initials match: same surname and matching leading first-name initial ("Doe, J." vs "Doe, John")
    same_surname_and_initial = bool(
        surname_a
        and surname_a == surname_b
        and first_a
        and first_b
        and first_a[0] == first_b[0]
    )
    if same_surname_and_initial and (
        len(first_a) == 1 or len(first_b) == 1 or first_a == first_b
    ):
        return _with_scope("Same surname & initial", 76)

    # Subset / partial name match ("John" vs "Doe, John", or "Dela Cruz" vs "Dela Cruz, Juan")
    if set_a and set_b and (set_a < set_b or set_b < set_a):
        shorter = set_a if len(set_a) < len(set_b) else set_b
        # Single-word token ("John") requires >= 3 chars to avoid noise on initials
        if any(len(t) >= 3 for t in shorter):
            base = 70 if len(shorter) == 1 else 78
            return _with_scope("Partial / single-name match", base)

    # Fuzzy spelling similarity across full normalized names.
    # Relax slightly when surname and first-name initial already match
    # (e.g., "Jumawan, Haidee" vs "Jumawan, Heidi" -> 0.8276).
    threshold = 0.80 if same_surname_and_initial else 0.86
    # Fast exact upper bound avoids SequenceMatcher on pairs that cannot reach threshold.
    if _length_upper_bound(len(norm_a), len(norm_b)) >= threshold:
        ratio = SequenceMatcher(None, norm_a, norm_b).ratio()
        if ratio >= threshold:
            return _with_scope("Similar spelling", int(round(ratio * 80)))

    # Order-insensitive fuzzy spelling similarity ("Olga, Ipsico" vs "Ipsioco, Olga")
    if _length_upper_bound(len(sorted_str_a), len(sorted_str_b)) >= 0.86:
        sorted_ratio = SequenceMatcher(None, sorted_str_a, sorted_str_b).ratio()
        if sorted_ratio >= 0.86:
            return _with_scope("Similar spelling", int(round(sorted_ratio * 80)))

    return None


def classify_duplicate_candidate(
    name_a: str,
    name_b: str,
    *,
    location_id_a: UUID | None = None,
    location_id_b: UUID | None = None,
    department_id_a: UUID | None = None,
    department_id_b: UUID | None = None,
) -> tuple[str, int] | None:
    """Classify two person names as possible duplicates with (reason, score 0-100)."""
    return classify_duplicate_features(
        precompute_name_features(name_a),
        precompute_name_features(name_b),
        location_id_a=location_id_a,
        location_id_b=location_id_b,
        department_id_a=department_id_a,
        department_id_b=department_id_b,
    )
