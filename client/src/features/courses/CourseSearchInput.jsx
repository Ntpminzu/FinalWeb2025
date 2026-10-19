import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router';
import { api } from '../../lib/http.js';
import { Price } from './CourseCard.jsx';

export default function CourseSearchInput({
  initialValue = '', categoryId = '', sort = 'relevance', visible = true,
  preserveFilterChanges = false, ...inputProps
}) {
  const [draft, setDraft] = useState(initialValue);
  const [open, setOpen] = useState(false);
  const [composing, setComposing] = useState(false);
  const [result, setResult] = useState(null);
  const [active, setActive] = useState(-1);
  const input = useRef(null);
  const wrapper = useRef(null);
  const list = useRef(null);
  const timer = useRef(null);
  const controller = useRef(null);
  const generation = useRef(0);
  const composition = useRef(false);
  const pointerInside = useRef(false);
  const location = useLocation();
  const navigationType = useNavigationType();
  const previous = useRef({ location, categoryId, sort });
  const navigate = useNavigate();
  const listId = useId();
  const q = draft.trim().normalize('NFC');
  const eligible = [...q].length >= 2 && /[\p{L}\p{N}]/u.test(q);
  const shown = open && visible && eligible && !composing;
  const context = JSON.stringify([draft, categoryId, sort, location.key]);

  const cancel = useCallback(() => {
    generation.current++;
    clearTimeout(timer.current);
    controller.current?.abort();
  }, []);
  const reset = useCallback(() => {
    cancel();
    setResult(null);
    setActive(-1);
  }, [cancel]);
  const dismiss = useCallback(() => {
    reset();
    setOpen(false);
  }, [reset]);

  useLayoutEffect(() => {
    const before = previous.current;
    if (before.location.key !== location.key) {
      const withoutFilters = (search) => {
        const params = new URLSearchParams(search);
        params.delete('categoryId');
        params.delete('sort');
        params.delete('page');
        return params.toString();
      };
      const filterChange = preserveFilterChanges && navigationType !== 'POP' &&
        before.location.pathname === location.pathname &&
        withoutFilters(before.location.search) === withoutFilters(location.search) &&
        (before.categoryId !== categoryId || before.sort !== sort);
      reset();
      if (!filterChange || document.activeElement !== input.current) setOpen(false);
    } else if (before.categoryId !== categoryId || before.sort !== sort) {
      reset();
    }
    if (!visible) dismiss();
    previous.current = { location, categoryId, sort };
  }, [location, categoryId, sort, visible, navigationType, preserveFilterChanges, reset, dismiss]);

  useEffect(() => {
    cancel();
    if (!shown) return cancel;
    const revision = generation.current;
    const abort = new AbortController();
    controller.current = abort;
    timer.current = setTimeout(async () => {
      setResult({ context, revision, phase: 'loading', items: [] });
      const params = new URLSearchParams({ q, sort, page: '1', limit: '5' });
      if (categoryId) params.set('categoryId', categoryId);
      try {
        const response = await api.request(`/courses?${params}`, { auth: false, signal: abort.signal });
        if (!abort.signal.aborted && revision === generation.current) {
          setActive(-1);
          setResult({ context, revision, phase: 'success', items: response.data.slice(0, 5) });
        }
      } catch (error) {
        if (!abort.signal.aborted && revision === generation.current) {
          setResult({ context, revision, phase: 'error', items: [], error });
        }
      }
    }, 250);
    return cancel;
  }, [draft, q, categoryId, sort, shown, context, cancel]);

  useEffect(() => {
    const form = input.current.form;
    function submit(event) {
      if (composition.current) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      cancel();
    }
    function submitted(event) {
      // React's root listener must read the footer submitter before it is unmounted.
      if (event.target === form) dismiss();
    }
    function outside(event) {
      if (!wrapper.current?.contains(event.target)) dismiss();
    }
    function pointerEnd() {
      pointerInside.current = false;
    }
    form.addEventListener('submit', submit);
    document.addEventListener('submit', submitted);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside);
    document.addEventListener('click', pointerEnd);
    document.addEventListener('pointercancel', pointerEnd);
    window.addEventListener('blur', dismiss);
    return () => {
      form.removeEventListener('submit', submit);
      document.removeEventListener('submit', submitted);
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('click', pointerEnd);
      document.removeEventListener('pointercancel', pointerEnd);
      window.removeEventListener('blur', dismiss);
    };
  }, [cancel, dismiss]);

  const current = shown && result?.context === context && result.revision === generation.current ? result : null;
  const items = current?.items || [];
  const selected = items[active];
  useEffect(() => {
    const row = list.current?.children[active];
    if (!row) return;
    const top = row.offsetTop;
    const bottom = top + row.offsetHeight;
    if (top < list.current.scrollTop) list.current.scrollTop = top;
    else if (bottom > list.current.scrollTop + list.current.clientHeight)
      list.current.scrollTop = bottom - list.current.clientHeight;
  }, [active, current]);

  function choose(course) {
    if (!current || current.revision !== generation.current) return;
    dismiss();
    navigate(`/courses/${course.id}`);
  }
  let status = 'Đang chờ tìm kiếm…';
  if (current?.phase === 'loading') status = 'Đang tìm khóa học…';
  if (current?.phase === 'success') status = items.length ? `${items.length} khóa học gợi ý.` : 'Chưa có khóa học phù hợp.';
  if (current?.phase === 'error') status = current.error.status === 422
    ? 'Từ khóa quá rộng. Hãy nhập cụ thể hơn.'
    : 'Tạm thời chưa tải được gợi ý. Bạn vẫn có thể tìm kiếm toàn bộ.';

  return (
    <div
      className="course-search-input"
      ref={wrapper}
      onPointerDownCapture={() => { pointerInside.current = true; }}
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget)) return;
        // Touch can blur to null before click; the pointer target still belongs to this widget.
        if (!event.relatedTarget && pointerInside.current) return;
        dismiss();
      }}
    >
      <input
        {...inputProps}
        ref={input}
        name="q"
        type="search"
        maxLength={200}
        autoComplete="off"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={shown}
        aria-controls={shown ? listId : undefined}
        aria-activedescendant={selected ? `${listId}-${selected.id}` : undefined}
        value={draft}
        onFocus={() => setOpen(true)}
        onChange={(event) => {
          reset();
          setDraft(event.target.value);
          setOpen(true);
        }}
        onCompositionStart={() => {
          composition.current = true;
          setComposing(true);
          reset();
        }}
        onCompositionEnd={(event) => {
          composition.current = false;
          reset();
          setComposing(false);
          setDraft(event.currentTarget.value);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (composition.current || event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (event.key === 'Escape') {
            event.preventDefault();
            dismiss();
          } else if (shown && items.length && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
            event.preventDefault();
            setActive((index) => event.key === 'ArrowDown'
              ? (index + 1) % items.length : (index <= 0 ? items.length - 1 : index - 1));
          } else if (event.key === 'Enter' && selected) {
            event.preventDefault();
            choose(selected);
          }
        }}
      />
      {shown && (
        <div className="course-suggestions">
          <p className="course-suggestions-status" role="status" aria-live="polite">{status}</p>
          <div className="course-suggestions-list" id={listId} role="listbox" tabIndex={-1} aria-label="Khóa học gợi ý" ref={list}>
            {items.map((course, index) => (
              <div
                key={course.id}
                id={`${listId}-${course.id}`}
                role="option"
                aria-selected={active === index}
                className="course-suggestion"
                onPointerDown={(event) => { if (event.pointerType === 'mouse') event.preventDefault(); }}
                onClick={() => choose(course)}
              >
                <img
                  src={course.thumbnail || '/imgs/course-placeholder.svg'}
                  alt=""
                  onError={(event) => {
                    if (!event.currentTarget.src.endsWith('/imgs/course-placeholder.svg'))
                      event.currentTarget.src = '/imgs/course-placeholder.svg';
                  }}
                />
                <span className="course-suggestion-description">
                  <span className="course-suggestion-title">{course.title}</span>
                  <Price course={course} />
                </span>
              </div>
            ))}
          </div>
          <button className="course-suggestions-all" type="submit">Xem tất cả kết quả</button>
        </div>
      )}
    </div>
  );
}
