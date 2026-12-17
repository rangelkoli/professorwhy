from app import canvas


def test_drain_fences_holds_partial_fences_across_chunks():
    events, rest = canvas.drain_fences("Hello ``")
    assert events == [("delta", "Hello ")] and rest == "``"
    events, rest = canvas.drain_fences(rest + "`canvas\n{\"ops\": []}`", final=False)
    assert events == [] and rest == "```canvas\n{\"ops\": []}`"
    events, rest = canvas.drain_fences(rest + "``", final=False)
    assert events == [("canvas", '{"ops": []}')] and rest == ""
    events, rest = canvas.drain_fences(rest + " after", final=False)
    assert events == [("delta", " after")] and rest == ""


def test_drain_fences_keeps_other_backticks_as_text():
    events, rest = canvas.drain_fences("use ```js here", final=True)
    assert "".join(body for kind, body in events if kind == "delta") == "use ```js here"
    assert rest == ""


def test_drain_fences_tags_json_fence_as_json():
    events, rest = canvas.drain_fences('Hi\n```json\n{"ops": []}\n```\nbye', final=True)
    assert events == [("delta", "Hi\n"), ("json", '{"ops": []}'), ("delta", "\nbye")]
    assert rest == ""


def test_apply_ops_adds_updates_and_removes():
    doc = canvas.empty_doc()
    doc, applied = canvas.apply_ops(
        doc,
        [
            {"op": "add", "element": {"id": "a", "kind": "text", "x": 10, "y": 20, "text": "hi"}},
            {"op": "add", "element": {"id": "b", "kind": "arrow", "from": [0, 0], "to": [999, 50]}},
            {"op": "add", "element": {"id": "bad", "kind": "text", "x": 1, "y": 1}},
        ],
    )
    assert [e["id"] for e in doc["elements"]] == ["a", "b"]
    assert doc["elements"][1]["to"] == [900, 50]
    assert len(applied) == 2
    doc, applied = canvas.apply_ops(doc, [{"op": "update", "id": "a", "patch": {"x": 30, "text": "bye"}}])
    assert applied[0]["patch"]["x"] == 30.0 and applied[0]["patch"]["text"] == "bye"
    assert doc["elements"][0] == {"id": "a", "kind": "text", "x": 30.0, "y": 20.0, "text": "bye"}
    doc, _ = canvas.apply_ops(doc, [{"op": "remove", "id": "a"}])
    assert [e["id"] for e in doc["elements"]] == ["b"]
    doc, applied = canvas.apply_ops(doc, [{"op": "clear"}])
    assert doc["elements"] == [] and applied == [{"op": "clear"}]


def test_apply_ops_add_with_existing_id_does_not_overwrite():
    doc, _ = canvas.apply_ops(
        canvas.empty_doc(),
        [{"op": "add", "element": {"id": "a", "kind": "text", "x": 10, "y": 20, "text": "hi"}}],
    )
    doc2, applied = canvas.apply_ops(
        doc,
        [{"op": "add", "element": {"id": "a", "kind": "text", "x": 99, "y": 99, "text": "new"}}],
    )
    assert applied == [] and doc2 == doc
    assert doc2["elements"][0]["text"] == "hi"


def test_clean_element_ignores_bad_tone_types():
    doc, applied = canvas.apply_ops(
        canvas.empty_doc(),
        [
            {"op": "add", "element": {"id": "a", "kind": "text", "x": 1, "y": 1, "text": "x", "tone": [1]}},
            {"op": "add", "element": {"id": "b", "kind": "text", "x": 2, "y": 2, "text": "y", "tone": True}},
        ],
    )
    assert len(applied) == 2
    assert all("tone" not in element for element in doc["elements"])


def test_apply_state_gates_done_on_mastery():
    doc, complete = canvas.apply_state(
        canvas.empty_doc(), {"objectives": ["One", "Two"], "phase": "check"}
    )
    assert not complete and doc["phase"] == "check"
    assert [o["id"] for o in doc["objectives"]] == ["o1", "o2"]
    doc, complete = canvas.apply_state(doc, {"mastered": ["o1"], "phase": "done"})
    assert not complete and doc["phase"] == "mastery"
    doc, complete = canvas.apply_state(doc, {"mastered": ["o1", "o2"], "phase": "done"})
    assert complete and doc["phase"] == "done"
    assert all(o["mastered"] for o in doc["objectives"])
