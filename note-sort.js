(function (root) {
  "use strict";

  const DEFAULT_ORDER = "created-newest";
  const ORDERS = new Set(["created-newest", "created-oldest", "modified-newest", "modified-oldest", "title-ascending", "title-descending", "manual"]);

  function normalizeOrder(value) {
    return ORDERS.has(value) ? value : DEFAULT_ORDER;
  }

  function normalizeFallbackOrder(value) {
    const order = normalizeOrder(value);
    return order === "manual" ? DEFAULT_ORDER : order;
  }

  function dateFieldFor(value) {
    const order = normalizeOrder(value);
    if (order === "created-newest" || order === "created-oldest") return "createdAt";
    if (order === "modified-newest" || order === "modified-oldest") return "modifiedAt";
    return null;
  }

  function displayDateFieldFor(value) {
    return dateFieldFor(value) || "modifiedAt";
  }

  function normalizeWeekStart(value) {
    return Number.isInteger(value) && value >= 0 && value <= 6 ? value : 0;
  }

  function createDateGrouper(now, weekStart) {
    // Construct local midnights so a clock change never shifts a note into another day.
    const midnight = daysBack => new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysBack).getTime();
    const daysIntoWeek = (now.getDay() - normalizeWeekStart(weekStart) + 7) % 7;
    const today = midnight(0);
    const yesterday = midnight(1);
    const thisWeek = midnight(daysIntoWeek);
    const lastWeek = midnight(daysIntoWeek + 7);
    const previous30 = midnight(29);
    return function group(date) {
      if (date >= today) return "Today";
      if (date >= yesterday) return "Yesterday";
      if (date >= thisWeek) return "This Week";
      if (date >= lastWeek) return "Last Week";
      if (date >= previous30) return "Previous 30 Days";
      return "Earlier";
    };
  }

  function timestamp(value) {
    if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    if (typeof value === "string" && value.trim()) {
      const parsed = Date.parse(value);
      return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
  }

  function stableRecordNameCompare(left, right) {
    return String(left.recordName || "").localeCompare(String(right.recordName || ""), undefined, { numeric: true, sensitivity: "base" });
  }

  function compareNotes(left, right, order) {
    const dateField = dateFieldFor(order);
    if (dateField) {
      const leftTime = timestamp(left[dateField]);
      const rightTime = timestamp(right[dateField]);
      if (leftTime == null && rightTime != null) return 1;
      if (leftTime != null && rightTime == null) return -1;
      if (leftTime != null && rightTime != null && leftTime !== rightTime) {
        const direction = order.endsWith("oldest") ? 1 : -1;
        return (leftTime - rightTime) * direction;
      }
      return stableRecordNameCompare(left, right);
    }

    const titleOrder = String(left.title || "").localeCompare(String(right.title || ""), undefined, { numeric: true, sensitivity: "base" });
    if (titleOrder !== 0) return order === "title-descending" ? -titleOrder : titleOrder;
    return stableRecordNameCompare(left, right);
  }

  function sortManualNotes(notes, manualState) {
    const items = Array.from(notes || []);
    const fallbackOrder = normalizeFallbackOrder(manualState?.fallbackOrder);
    const fallback = sortNotes(items, fallbackOrder);
    const fallbackPosition = new Map(fallback.map((note, index) => [note.recordName, index]));
    const orders = manualState?.orders instanceof Map ? manualState.orders : new Map();
    const positions = new Map(Array.from(orders, ([folderId, order]) => [folderId,
      new Map((Array.isArray(order) ? order : []).map((id, index) => [id, index]))]));
    const folderFor = typeof manualState?.folderFor === "function"
      ? manualState.folderFor
      : note => ({ id: note.folderPath || "", path: note.folderPath || "" });
    const folder = note => {
      const value = folderFor(note);
      return value && typeof value === "object" ? { id: String(value.id || ""), path: String(value.path || "") } :
        { id: String(value || ""), path: String(value || "") };
    };
    return items.sort((left, right) => {
      const a = folder(left), b = folder(right);
      const sameFolder = a.id === b.id && a.path === b.path;
      if (!sameFolder) {
        const pathOrder = a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: "base" });
        if (pathOrder) return pathOrder;
      } else {
        const map = positions.get(a.id);
        const aPosition = map?.get(left.recordName), bPosition = map?.get(right.recordName);
        if (aPosition !== undefined && bPosition !== undefined && aPosition !== bPosition) return aPosition - bPosition;
        if (aPosition === undefined && bPosition !== undefined) return -1;
        if (aPosition !== undefined && bPosition === undefined) return 1;
      }
      return (fallbackPosition.get(left.recordName) ?? Number.MAX_SAFE_INTEGER) -
        (fallbackPosition.get(right.recordName) ?? Number.MAX_SAFE_INTEGER);
    });
  }

  function sortNotes(notes, value, manualState) {
    const order = normalizeOrder(value);
    if (order === "manual") return sortManualNotes(notes, manualState);
    return Array.from(notes || []).sort(function (left, right) { return compareNotes(left, right, order); });
  }

  root.ArborNoteSorting = Object.freeze({
    defaultOrder: DEFAULT_ORDER,
    isOrder: function (value) { return ORDERS.has(value); },
    normalizeOrder,
    normalizeFallbackOrder,
    normalizeWeekStart,
    createDateGrouper,
    dateFieldFor: dateFieldFor,
    displayDateFieldFor: displayDateFieldFor,
    sortNotes: sortNotes
  });
})(typeof window !== "undefined" ? window : globalThis);
