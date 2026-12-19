"""Shared in-memory DynamoDB stub for local development and unit tests (never touches AWS)."""

from __future__ import annotations

import copy
import re
from typing import Any

from boto3.dynamodb.types import TypeDeserializer

from db import ConflictError

_DESERIALIZER = TypeDeserializer()


def _deserialize_item(av_map: dict[str, Any]) -> dict[str, Any]:
    return {k: _DESERIALIZER.deserialize(v) for k, v in av_map.items()}


def _split_top_level_commas(text: str) -> list[str]:
    parts: list[str] = []
    depth = 0
    start = 0
    for idx, ch in enumerate(text):
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
        elif ch == "," and depth == 0:
            parts.append(text[start:idx])
            start = idx + 1
    parts.append(text[start:])
    return parts


def _apply_update_expression(
    item: dict[str, Any],
    expr: str,
    names: dict[str, str] | None,
    values: dict[str, Any],
) -> dict[str, Any]:
    """Applies DynamoDB SET and REMOVE clauses (including `attr + :one` and `list_append(...)`)."""
    updated = copy.deepcopy(item)
    name_map = names or {}

    def resolve_name(token: str) -> str:
        token = token.strip()
        return name_map.get(token, token)

    stripped = expr.strip()
    # Support optional `SET ...` followed by optional `REMOVE ...`, or standalone `REMOVE ...`.
    remove_part = ""
    set_part = ""
    upper = stripped.upper()
    if upper.startswith("SET "):
        rem_match = re.search(r"\s+REMOVE\s+", stripped, re.IGNORECASE)
        if rem_match:
            set_part = stripped[4 : rem_match.start()].strip()
            remove_part = stripped[rem_match.end() :].strip()
        else:
            set_part = stripped[4:].strip()
    elif upper.startswith("REMOVE "):
        remove_part = stripped[7:].strip()
    else:
        raise NotImplementedError(f"Unsupported UpdateExpression: {expr}")

    if set_part:
        clauses = _split_top_level_commas(set_part)
        for raw_clause in clauses:
            left, right = raw_clause.split("=", 1)
            attr_name = resolve_name(left)
            rhs = right.strip()

            plus_match = re.match(r"^([#\w]+)\s*\+\s*(:\w+)$", rhs)
            append_match = re.match(
                r"^list_append\(\s*if_not_exists\(\s*([#\w]+)\s*,\s*(:\w+)\s*\)\s*,\s*(:\w+)\s*\)$",
                rhs,
            )
            if append_match:
                target_attr = resolve_name(append_match.group(1))
                default_list = list(values[append_match.group(2)])
                extra_list = list(values[append_match.group(3)])
                base_list = list(updated.get(target_attr, default_list))
                base_list.extend(extra_list)
                updated[attr_name] = base_list
            elif plus_match:
                base_attr = resolve_name(plus_match.group(1))
                delta = values[plus_match.group(2)]
                updated[attr_name] = int(updated.get(base_attr, 0)) + int(delta)
            elif rhs in values:
                updated[attr_name] = copy.deepcopy(values[rhs])
            else:
                raise NotImplementedError(f"Unsupported SET RHS: {rhs}")

    if remove_part:
        for raw_attr in _split_top_level_commas(remove_part):
            attr_name = resolve_name(raw_attr)
            updated.pop(attr_name, None)

    return updated


def _check_condition(
    item: dict[str, Any] | None,
    cond: str,
    names: dict[str, str] | None,
    values: dict[str, Any],
) -> None:
    if not cond:
        return
    name_map = names or {}
    parts = [p.strip() for p in cond.split(" AND ")]
    for part in parts:
        if part == "attribute_not_exists(PK)":
            if item is not None:
                raise ConflictError("Item already exists")
            continue
        if part == "attribute_exists(PK)":
            if item is None:
                raise ConflictError("Item does not exist")
            continue
        eq_match = re.match(r"^([#\w]+)\s*=\s*(:\w+)$", part)
        if eq_match:
            if item is None:
                raise ConflictError("Optimistic lock conflict: missing item")
            attr = name_map.get(eq_match.group(1), eq_match.group(1))
            if item.get(attr) != values[eq_match.group(2)]:
                raise ConflictError("Optimistic lock conflict")
            continue
        raise NotImplementedError(f"Unsupported ConditionExpression: {part}")


class InMemoryDynamoDB:
    """In-memory DynamoDB Table + Client stub supporting Base, GSI1, GSI2, and TransactWriteItems."""

    def __init__(self, page_size: int | None = None) -> None:
        self.items: dict[tuple[str, str], dict[str, Any]] = {}
        self.page_size = page_size

    def Table(self, _name: str) -> "InMemoryDynamoDB":
        return self

    @property
    def meta(self) -> "InMemoryDynamoDB":
        return self

    @property
    def client(self) -> "InMemoryDynamoDB":
        return self

    def put_item(self, Item: dict[str, Any]) -> dict[str, Any]:
        self.items[(Item["PK"], Item["SK"])] = copy.deepcopy(Item)
        return {}

    def get_item(self, Key: dict[str, str]) -> dict[str, Any]:
        item = self.items.get((Key["PK"], Key["SK"]))
        return {"Item": copy.deepcopy(item)} if item else {}

    def delete_item(self, Key: dict[str, str]) -> dict[str, Any]:
        self.items.pop((Key["PK"], Key["SK"]), None)
        return {}

    def update_item(
        self,
        Key: dict[str, str],
        UpdateExpression: str,
        ExpressionAttributeValues: dict[str, Any],
        ExpressionAttributeNames: dict[str, str] | None = None,
        ConditionExpression: str = "",
        ReturnValues: str = "NONE",
    ) -> dict[str, Any]:
        key = (Key["PK"], Key["SK"])
        existing = self.items.get(key)
        _check_condition(existing, ConditionExpression, ExpressionAttributeNames, ExpressionAttributeValues)
        base_item = existing if existing is not None else {"PK": Key["PK"], "SK": Key["SK"]}
        updated = _apply_update_expression(
            base_item, UpdateExpression, ExpressionAttributeNames, ExpressionAttributeValues
        )
        self.items[key] = updated
        return {"Attributes": copy.deepcopy(updated)}

    def query(self, **kwargs: Any) -> dict[str, Any]:
        expr = kwargs["KeyConditionExpression"]
        index_name = kwargs.get("IndexName")
        matches = [
            copy.deepcopy(item)
            for item in self.items.values()
            if self._matches_key_expr(item, expr, index_name)
        ]
        matches.sort(key=lambda it: (it["PK"], it["SK"]))
        start_idx = 0
        excl_start = kwargs.get("ExclusiveStartKey")
        if excl_start is not None:
            start_idx = int(excl_start.get("_offset", 0))
        effective_limit = kwargs.get("Limit")
        if self.page_size is not None and (effective_limit is None or self.page_size < effective_limit):
            effective_limit = self.page_size
        if effective_limit is not None:
            end_idx = start_idx + effective_limit
            page = matches[start_idx:end_idx]
            resp: dict[str, Any] = {"Items": page}
            if end_idx < len(matches):
                resp["LastEvaluatedKey"] = {"_offset": end_idx}
            return resp
        return {"Items": matches[start_idx:]}

    def _matches_key_expr(self, item: dict[str, Any], expr: Any, index_name: str | None) -> bool:
        op = expr.expression_operator
        values = expr._values
        if op == "AND":
            return self._matches_key_expr(item, values[0], index_name) and self._matches_key_expr(
                item, values[1], index_name
            )
        key_name = values[0].name
        expected = values[1]
        actual = item.get(key_name)
        if actual is None:
            return False
        if op == "=":
            return actual == expected
        if op == "<=":
            return str(actual) <= str(expected)
        if op == "begins_with":
            return str(actual).startswith(str(expected))
        raise NotImplementedError(f"Unsupported key op: {op}")

    def transact_write_items(self, TransactItems: list[dict[str, Any]]) -> dict[str, Any]:
        if len(TransactItems) > 100:
            raise ConflictError(
                f"DynamoDB TransactWriteItems supports at most 100 items per call (got {len(TransactItems)})."
            )
        staged = copy.deepcopy(self.items)
        seen_keys: set[tuple[str, str]] = set()
        for entry in TransactItems:
            if "Put" in entry:
                put = entry["Put"]
                raw = _deserialize_item(put["Item"])
                key = (raw["PK"], raw["SK"])
                if key in seen_keys:
                    raise ConflictError(f"Transaction request cannot include multiple operations on one item: {key}")
                seen_keys.add(key)
                _check_condition(
                    staged.get(key),
                    put.get("ConditionExpression", ""),
                    put.get("ExpressionAttributeNames"),
                    _deserialize_item(put.get("ExpressionAttributeValues", {})),
                )
                staged[key] = raw
            elif "Delete" in entry:
                key_map = _deserialize_item(entry["Delete"]["Key"])
                key = (key_map["PK"], key_map["SK"])
                if key in seen_keys:
                    raise ConflictError(f"Transaction request cannot include multiple operations on one item: {key}")
                seen_keys.add(key)
                staged.pop(key, None)
            elif "Update" in entry:
                upd = entry["Update"]
                key_map = _deserialize_item(upd["Key"])
                key = (key_map["PK"], key_map["SK"])
                if key in seen_keys:
                    raise ConflictError(f"Transaction request cannot include multiple operations on one item: {key}")
                seen_keys.add(key)
                vals = _deserialize_item(upd.get("ExpressionAttributeValues", {}))
                names = upd.get("ExpressionAttributeNames")
                existing = staged.get(key)
                _check_condition(existing, upd.get("ConditionExpression", ""), names, vals)
                if existing is None:
                    raise ConflictError(f"Missing target item for Update: {key}")
                staged[key] = _apply_update_expression(existing, upd["UpdateExpression"], names, vals)
        self.items = staged
        return {}
