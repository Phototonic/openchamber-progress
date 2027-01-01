// node_modules/@opencode/plugin/dist/promise/plugin.js
function define(plugin) {
  return plugin;
}
// node_modules/effect/dist/Pipeable.js
var pipeArguments = (self, args) => {
  switch (args.length) {
    case 0:
      return self;
    case 1:
      return args[0](self);
    case 2:
      return args[1](args[0](self));
    case 3:
      return args[2](args[1](args[0](self)));
    case 4:
      return args[3](args[2](args[1](args[0](self))));
    case 5:
      return args[4](args[3](args[2](args[1](args[0](self)))));
    case 6:
      return args[5](args[4](args[3](args[2](args[1](args[0](self))))));
    case 7:
      return args[6](args[5](args[4](args[3](args[2](args[1](args[0](self)))))));
    case 8:
      return args[7](args[6](args[5](args[4](args[3](args[2](args[1](args[0](self))))))));
    case 9:
      return args[8](args[7](args[6](args[5](args[4](args[3](args[2](args[1](args[0](self)))))))));
    default: {
      let ret = self;
      for (let i = 0, len = args.length;i < len; i++) {
        ret = args[i](ret);
      }
      return ret;
    }
  }
};
var Prototype = {
  pipe() {
    return pipeArguments(this, arguments);
  }
};
var Class = /* @__PURE__ */ function() {
  function PipeableBase() {}
  PipeableBase.prototype = Prototype;
  return PipeableBase;
}();

// node_modules/effect/dist/Function.js
var dual = function(arity, body) {
  if (typeof arity === "function") {
    return function() {
      return arity(arguments) ? body.apply(this, arguments) : (self) => body(self, ...arguments);
    };
  }
  switch (arity) {
    case 0:
    case 1:
      throw new RangeError(`Invalid arity ${arity}`);
    case 2:
      return function(a, b) {
        if (arguments.length >= 2) {
          return body(a, b);
        }
        return function(self) {
          return body(self, a);
        };
      };
    case 3:
      return function(a, b, c) {
        if (arguments.length >= 3) {
          return body(a, b, c);
        }
        return function(self) {
          return body(self, a, b);
        };
      };
    default:
      return function() {
        if (arguments.length >= arity) {
          return body.apply(this, arguments);
        }
        const args = arguments;
        return function(self) {
          return body(self, ...args);
        };
      };
  }
};
var identity = (a) => a;
var constant = (value) => () => value;
var constTrue = /* @__PURE__ */ constant(true);
var constUndefined = /* @__PURE__ */ constant(undefined);
var constVoid = constUndefined;
function memoize(f) {
  const cache = new WeakMap;
  return (a) => {
    const cached = cache.get(a);
    if (cached !== undefined)
      return cached;
    const result = f(a);
    cache.set(a, result);
    return result;
  };
}
function memoizeIdempotent(f) {
  const cache = new WeakMap;
  return (a) => {
    const cached = cache.get(a);
    if (cached !== undefined)
      return cached;
    const result = f(a);
    cache.set(a, result);
    if (result !== a) {
      cache.set(result, result);
    }
    return result;
  };
}

// node_modules/effect/dist/internal/equal.js
var getAllObjectKeys = (obj) => {
  const keys = new Set(Reflect.ownKeys(obj));
  if (obj.constructor === Object)
    return keys;
  if (obj instanceof Error) {
    keys.delete("stack");
  }
  const proto = Object.getPrototypeOf(obj);
  let current = proto;
  while (current !== null && current !== Object.prototype) {
    const ownKeys = Reflect.ownKeys(current);
    for (let i = 0;i < ownKeys.length; i++) {
      keys.add(ownKeys[i]);
    }
    current = Object.getPrototypeOf(current);
  }
  if (keys.has("constructor") && typeof obj.constructor === "function" && proto === obj.constructor.prototype) {
    keys.delete("constructor");
  }
  return keys;
};
var byReferenceInstances = /* @__PURE__ */ new WeakSet;
var viewBytes = (view) => new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
var isArrayBufferLike = (u) => u instanceof ArrayBuffer || typeof SharedArrayBuffer !== "undefined" && u instanceof SharedArrayBuffer;
var bufferBytes = (buffer) => {
  try {
    return new Uint8Array(buffer);
  } catch {
    return;
  }
};

// node_modules/effect/dist/internal/hash.js
var backEdges = 0;
var addBackEdge = () => {
  backEdges++;
};

// node_modules/effect/dist/Predicate.js
function isString(input) {
  return typeof input === "string";
}
function isNumber(input) {
  return typeof input === "number";
}
function isBoolean(input) {
  return typeof input === "boolean";
}
function isSymbol(input) {
  return typeof input === "symbol";
}
function isPropertyKey(u) {
  return isString(u) || isNumber(u) || isSymbol(u);
}
function isFunction(input) {
  return typeof input === "function";
}
function isNotNullish(input) {
  return input != null;
}
function isUnknown(_) {
  return true;
}
function isObject(input) {
  return typeof input === "object" && input !== null && !Array.isArray(input);
}
function isObjectKeyword(input) {
  return typeof input === "object" && input !== null || isFunction(input);
}
var hasProperty = /* @__PURE__ */ dual(2, (self, property) => isObjectKeyword(self) && (property in self));
function isError(input) {
  return input instanceof Error;
}

// node_modules/effect/dist/Hash.js
var symbol = "~effect/Hash";
var hash = (self) => {
  switch (typeof self) {
    case "number":
      return number(self);
    case "bigint":
      return string(self.toString(10));
    case "string":
      return string(self);
    case "function":
    case "object": {
      if (self === null) {
        break;
      } else if (self instanceof Date) {
        if (Number.isNaN(self.getTime())) {
          return string("Invalid Date");
        }
        return string(self.toISOString());
      } else if (self instanceof RegExp) {
        return string(self.toString());
      } else {
        if (byReferenceInstances.has(self)) {
          return random(self);
        }
        const cached = hashCache.get(self);
        if (cached !== undefined) {
          return cached;
        }
        if (visitedObjects.has(self)) {
          addBackEdge();
          return string("[Circular]");
        }
        visitedObjects.add(self);
        const seen = backEdges;
        let h;
        try {
          if (symbol in self) {
            h = self[symbol]();
          } else if (typeof self === "function") {
            h = random(self);
          } else if (isArrayBufferLike(self)) {
            const bytes = bufferBytes(self);
            h = bytes === undefined ? random(self) : array(bytes);
          } else if (self instanceof DataView) {
            h = array(viewBytes(self));
          } else if (Array.isArray(self) || ArrayBuffer.isView(self)) {
            h = array(self);
          } else if (self instanceof Map) {
            h = hashMap(self);
          } else if (self instanceof Set) {
            h = hashSet(self);
          } else {
            h = structure(self);
          }
        } finally {
          visitedObjects.delete(self);
        }
        if (seen === backEdges) {
          hashCache.set(self, h);
        }
        return h;
      }
    }
  }
  return optimize(mix(string(String(self))));
};
var random = (self) => {
  if (!randomHashCache.has(self)) {
    randomHashCache.set(self, optimize(Math.random() * 4294967296 | 0));
  }
  return randomHashCache.get(self);
};
var mix = (h) => {
  h ^= h >>> 16;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  h = Math.imul(h, 3266489909);
  return h ^ h >>> 16;
};
var combine = /* @__PURE__ */ dual(2, (self, b) => mix(Math.imul(self, 2654435761) + Math.imul(b, 2246822507)));
var optimize = (n) => n & 3221225471 | n >>> 1 & 1073741824;
var float64 = /* @__PURE__ */ new DataView(/* @__PURE__ */ new ArrayBuffer(8));
var number = (n) => {
  const h = n | 0;
  if (h === n) {
    return optimize(h);
  }
  float64.setFloat64(0, n !== n ? NaN : n);
  return optimize(combine(float64.getInt32(0), float64.getInt32(4)));
};
var string = (str) => {
  let h = 5381, i = str.length;
  while (i) {
    h = h * 33 ^ str.charCodeAt(--i);
  }
  return optimize(h);
};
var structureKeys = (o, keys) => {
  let h = 12289;
  for (const key of keys) {
    h ^= combine(hash(key), hash(o[key]));
  }
  return optimize(h);
};
var structure = (o) => structureKeys(o, getAllObjectKeys(o));
var unordered = (seed, f) => (iter) => {
  let h = seed;
  for (const element of iter) {
    h ^= f(element);
  }
  return optimize(h);
};
var array = (arr) => {
  let h = 6151;
  for (const element of arr) {
    h = combine(h, hash(element));
  }
  return optimize(h);
};
var hashMap = /* @__PURE__ */ unordered(/* @__PURE__ */ string("Map"), ([k, v]) => combine(hash(k), hash(v)));
var setSeed = /* @__PURE__ */ string("Set");
var hashSet = /* @__PURE__ */ unordered(setSeed, (element) => combine(setSeed, hash(element)));
var randomHashCache = /* @__PURE__ */ new WeakMap;
var hashCache = /* @__PURE__ */ new WeakMap;
var visitedObjects = /* @__PURE__ */ new WeakSet;

// node_modules/effect/dist/Equal.js
var symbol2 = "~effect/Equal";
function equals() {
  if (arguments.length === 1) {
    return (self) => compareBoth(self, arguments[0]);
  }
  return compareBoth(arguments[0], arguments[1]);
}
function compareBoth(self, that) {
  if (self === that)
    return true;
  if (self == null || that == null)
    return false;
  const selfType = typeof self;
  if (selfType !== typeof that) {
    return false;
  }
  if (selfType === "number" && self !== self && that !== that) {
    return true;
  }
  if (selfType !== "object" && selfType !== "function") {
    return false;
  }
  if (byReferenceInstances.has(self) || byReferenceInstances.has(that)) {
    return false;
  }
  return compareObjects(self, that);
}
function compareObjects(self, that) {
  const depth = pathLeft.length;
  for (let i = depth;i-- > 0; ) {
    if (pathLeft[i] === self && pathRight[i] === that)
      return true;
  }
  if (depth)
    return compareOnPath(self, that);
  let known = results.get(self);
  if (!known)
    results.set(self, known = new WeakMap);
  let result = known.get(that);
  if (result === undefined)
    known.set(that, result = compareOnPath(self, that));
  return result;
}
function compareOnPath(self, that) {
  pathLeft.push(self);
  pathRight.push(that);
  try {
    return compareStructure(self, that);
  } finally {
    pathLeft.pop();
    pathRight.pop();
  }
}
var pathLeft = [];
var pathRight = [];
var results = /* @__PURE__ */ new WeakMap;
function compareStructure(self, that) {
  if (hash(self) !== hash(that)) {
    return false;
  } else if (self instanceof Date) {
    if (!(that instanceof Date))
      return false;
    const selfTime = self.getTime();
    const thatTime = that.getTime();
    return selfTime === thatTime || Number.isNaN(selfTime) && Number.isNaN(thatTime);
  } else if (self instanceof RegExp) {
    return that instanceof RegExp && self.toString() === that.toString();
  }
  const bothEquals = isEqual(self);
  if (bothEquals !== isEqual(that) || typeof self === "function" && !bothEquals) {
    return false;
  } else if (bothEquals) {
    return self[symbol2](that);
  } else if (Array.isArray(self)) {
    if (!Array.isArray(that) || self.length !== that.length) {
      return false;
    }
    return compareArrays(self, that);
  } else if (isArrayBufferLike(self)) {
    if (!isArrayBufferLike(that) || self instanceof ArrayBuffer !== that instanceof ArrayBuffer) {
      return false;
    }
    const selfBytes = bufferBytes(self);
    const thatBytes = bufferBytes(that);
    return selfBytes !== undefined && thatBytes !== undefined && compareTypedArrays(selfBytes, thatBytes);
  } else if (ArrayBuffer.isView(self)) {
    const selfIsDataView = self instanceof DataView;
    if (!ArrayBuffer.isView(that) || self.byteLength !== that.byteLength || selfIsDataView !== that instanceof DataView) {
      return false;
    }
    if (selfIsDataView) {
      return compareTypedArrays(viewBytes(self), viewBytes(that));
    }
    return compareTypedArrays(self, that);
  } else if (self instanceof Map) {
    if (!(that instanceof Map) || self.size !== that.size) {
      return false;
    }
    return compareHashed(self, that, entryHash, equalEntries);
  } else if (self instanceof Set) {
    if (!(that instanceof Set) || self.size !== that.size) {
      return false;
    }
    return compareHashed(self, that, hash, compareBoth);
  }
  return compareRecords(self, that);
}
function compareArrays(self, that) {
  for (let i = 0;i < self.length; i++) {
    if (!compareBoth(self[i], that[i])) {
      return false;
    }
  }
  return true;
}
function compareTypedArrays(self, that) {
  if (self.length !== that.length) {
    return false;
  }
  for (let i = 0;i < self.length; i++) {
    if (self[i] !== that[i]) {
      return false;
    }
  }
  return true;
}
function compareRecords(self, that) {
  const selfKeys = getAllObjectKeys(self);
  const thatKeys = getAllObjectKeys(that);
  if (selfKeys.size !== thatKeys.size) {
    return false;
  }
  for (const key of selfKeys) {
    if (!thatKeys.has(key) || !compareBoth(self[key], that[key])) {
      return false;
    }
  }
  return true;
}
function compareHashed(self, that, hashOf, equivalent) {
  const groups = new Map;
  let remaining = 0;
  for (const item of that) {
    const h = hashOf(item);
    const group = groups.get(h);
    if (group)
      group.push(item);
    else
      groups.set(h, [item]);
    remaining++;
  }
  outer:
    for (const item of self) {
      const group = groups.get(hashOf(item));
      if (group) {
        for (let i = 0;i < group.length; i++) {
          if (equivalent(item, group[i])) {
            group[i] = group[group.length - 1];
            group.pop();
            remaining--;
            continue outer;
          }
        }
      }
      return false;
    }
  return remaining === 0;
}
var entryHash = (entry) => hash(entry[0]);
var equalEntries = (self, that) => compareBoth(self[0], that[0]) && compareBoth(self[1], that[1]);
var sameGroup = () => 0;
function makeCompareMap(keyEquivalence, valueEquivalence) {
  return makeCompareSet((self, that) => keyEquivalence(self[0], that[0]) && valueEquivalence(self[1], that[1]));
}
function makeCompareSet(equivalence) {
  return function compareSets(self, that) {
    return compareHashed(self, that, sameGroup, equivalence);
  };
}
var isEqual = (u) => hasProperty(u, symbol2);

// node_modules/effect/dist/Redactable.js
var symbolRedactable = /* @__PURE__ */ Symbol.for("~effect/Redactable");
var isRedactable = (u) => hasProperty(u, symbolRedactable);
function redact(u) {
  if (isRedactable(u))
    return getRedacted(u);
  return u;
}
function getRedacted(redactable) {
  return redactable[symbolRedactable](globalThis[currentFiberTypeId]?.context ?? emptyContext);
}
var currentFiberTypeId = "~effect/Fiber/currentFiber";
var emptyMap = /* @__PURE__ */ new Map;
var emptyContext = {
  "~effect/Context": {},
  base: emptyMap,
  depth: 0,
  mapUnsafe: emptyMap,
  pipe() {
    return pipeArguments(this, arguments);
  }
};

// node_modules/effect/dist/Formatter.js
function format(input, options) {
  const space = options?.space ?? 0;
  const ancestors = new WeakSet;
  const gap = !space ? "" : typeof space === "number" ? " ".repeat(space) : space;
  const ind = (d) => gap.repeat(d);
  const wrap = (v, body) => {
    const ctor = v?.constructor;
    return ctor && ctor !== Object.prototype.constructor && ctor.name ? `${ctor.name}(${body})` : body;
  };
  const ownKeys = (o) => {
    try {
      return Reflect.ownKeys(o);
    } catch {
      return ["[ownKeys threw]"];
    }
  };
  function recur(v, d = 0) {
    try {
      return recurUnsafe(v, d);
    } catch {
      if (typeof v === "object" && v !== null || typeof v === "function")
        ancestors.delete(v);
      return "[inspection threw]";
    }
  }
  function recurUnsafe(v, d = 0) {
    if (typeof v === "string")
      return JSON.stringify(v);
    if (typeof v === "number" || v == null || typeof v === "boolean" || typeof v === "symbol")
      return String(v);
    if (typeof v === "bigint")
      return String(v) + "n";
    if (typeof v === "object" || typeof v === "function") {
      if (ancestors.has(v))
        return CIRCULAR;
      ancestors.add(v);
      let output;
      if (symbolRedactable in v) {
        output = recur(getRedacted(v), d);
      } else if (Array.isArray(v)) {
        output = !gap || v.length <= 1 ? `[${v.map((x) => recur(x, d)).join(",")}]` : `[
${ind(d + 1)}${v.map((x) => recur(x, d + 1)).join(`,
` + ind(d + 1))}
${ind(d)}]`;
      } else if (v instanceof Date) {
        output = formatDate(v);
      } else if (!options?.ignoreToString && hasProperty(v, "toString") && typeof v["toString"] === "function" && v["toString"] !== Object.prototype.toString && v["toString"] !== Array.prototype.toString) {
        const s = safeToString(v);
        output = v instanceof Error && v.cause !== undefined ? `${s} (cause: ${recur(v.cause, d)})` : s;
      } else if (Symbol.iterator in v) {
        output = `${v.constructor.name}(${recur(Array.from(v), d)})`;
      } else {
        const keys = ownKeys(v);
        if (!gap || keys.length <= 1) {
          const body = `{${keys.map((k) => `${formatPropertyKey(k)}:${recur(safeGet(v, k), d)}`).join(",")}}`;
          output = wrap(v, body);
        } else {
          const body = `{
${keys.map((k) => `${ind(d + 1)}${formatPropertyKey(k)}: ${recur(safeGet(v, k), d + 1)}`).join(`,
`)}
${ind(d)}}`;
          output = wrap(v, body);
        }
      }
      ancestors.delete(v);
      return output;
    }
    return String(v);
  }
  return recur(input, 0);
}
var CIRCULAR = "[Circular]";
function formatPropertyKey(name) {
  return typeof name === "string" ? JSON.stringify(name) : String(name);
}
function formatPath(path) {
  return path.map((key) => `[${formatPropertyKey(key)}]`).join("");
}
function formatDate(date) {
  try {
    return date.toISOString();
  } catch {
    return "Invalid Date";
  }
}
function safeToString(input) {
  try {
    const s = input.toString();
    return typeof s === "string" ? s : String(s);
  } catch {
    return "[toString threw]";
  }
}
function safeGet(input, key) {
  try {
    return input[key];
  } catch {
    return "[property access threw]";
  }
}
function formatJson(input, options) {
  const ancestors = [];
  const sources = new WeakMap;
  return JSON.stringify(input, function(key, value) {
    const original = Object.getOwnPropertyDescriptor(sources.get(this) ?? this, key)?.value;
    const redacted = hasProperty(original, symbolRedactable) ? redact(original) : redact(value);
    if (typeof redacted === "bigint") {
      return format(redacted);
    }
    if (typeof redacted !== "object" || redacted === null) {
      return redacted;
    }
    const current = redacted instanceof Error && !hasProperty(redacted, "toJSON") ? {
      ...redacted,
      name: redacted.name,
      message: redacted.message
    } : redacted;
    while (ancestors.length > 0 && ancestors[ancestors.length - 1] !== this) {
      ancestors.pop();
    }
    if (ancestors.includes(redacted)) {
      return;
    }
    ancestors.push(redacted);
    if (current !== redacted) {
      ancestors.push(current);
    }
    if (!hasGetter(current) || isJsonPrimitiveWrapper(current)) {
      return current;
    }
    const view = redactingView(current);
    sources.set(view, current);
    ancestors.push(view);
    return view;
  }, options?.space) ?? "null";
}
function hasGetter(object) {
  for (const key of Object.getOwnPropertyNames(object)) {
    if (Object.getOwnPropertyDescriptor(object, key)?.get !== undefined) {
      return true;
    }
  }
  return false;
}
function redactingView(object) {
  const view = Array.isArray(object) ? [] : {};
  const keys = Array.isArray(object) ? Array.from({
    length: object.length
  }, (_, i) => String(i)) : Object.keys(object);
  for (const key of keys) {
    Object.defineProperty(view, key, {
      enumerable: true,
      get: () => {
        const value = Reflect.get(object, key);
        return Object.getOwnPropertyDescriptor(object, key)?.get !== undefined ? redact(value) : value;
      }
    });
  }
  return view;
}
function isJsonPrimitiveWrapper(object) {
  for (const valueOf of [Number.prototype.valueOf, Boolean.prototype.valueOf, String.prototype.valueOf]) {
    try {
      Reflect.apply(valueOf, object, []);
      return true;
    } catch {}
  }
  return false;
}

// node_modules/effect/dist/Inspectable.js
var NodeInspectSymbol = /* @__PURE__ */ Symbol.for("nodejs.util.inspect.custom");
var toJson = (input) => {
  try {
    input = redact(input);
    if (hasProperty(input, "toJSON") && isFunction(input["toJSON"]) && input["toJSON"].length === 0) {
      return input.toJSON();
    } else if (Array.isArray(input)) {
      return input.map(toJson);
    }
    return input;
  } catch {
    return "[toJSON threw]";
  }
};
var BaseProto = {
  toJSON() {
    return toJson(this);
  },
  [NodeInspectSymbol]() {
    return this.toJSON();
  },
  toString() {
    return format(this.toJSON());
  }
};

// node_modules/effect/dist/internal/stackTraceLimit.js
var isStackTraceLimitWritable = () => {
  const desc = Object.getOwnPropertyDescriptor(Error, "stackTraceLimit");
  if (desc === undefined) {
    return Object.isExtensible(Error);
  }
  return Object.hasOwn(desc, "writable") ? desc.writable === true : desc.set !== undefined;
};
var canWriteStackTraceLimit = /* @__PURE__ */ isStackTraceLimitWritable();
var getStackTraceLimit = () => Error.stackTraceLimit;
var setStackTraceLimit = (value) => {
  if (canWriteStackTraceLimit) {
    Error.stackTraceLimit = value;
  }
};

// node_modules/effect/dist/Utils.js
class SingleShotGen {
  constructor(self) {
    this.value = self;
    this.done = false;
  }
  next(a) {
    if (this.done) {
      this.value = a;
      return this;
    }
    this.done = true;
    return {
      value: this.value,
      done: false
    };
  }
}
var pickInternalCall = () => {
  const InternalTypeId = "~effect/Utils/internal";
  const standard = {
    [InternalTypeId]: (body) => {
      return body();
    }
  };
  const forced = {
    [InternalTypeId]: (body) => {
      try {
        return body();
      } finally {}
    }
  };
  const limit = getStackTraceLimit();
  if (limit === 0)
    return forced[InternalTypeId];
  setStackTraceLimit(2);
  const error = standard[InternalTypeId](() => new Error);
  setStackTraceLimit(limit);
  return error.stack?.includes(InternalTypeId) === true ? standard[InternalTypeId] : forced[InternalTypeId];
};
var internalCall = /* @__PURE__ */ pickInternalCall();

// node_modules/effect/dist/internal/record.js
function assignProperty(self, key, value) {
  if (key === "__proto__") {
    Object.defineProperty(self, key, {
      value,
      writable: true,
      enumerable: true,
      configurable: true
    });
  } else {
    self[key] = value;
  }
}
function assignProperties(self, source) {
  if (!Object.hasOwn(source, "__proto__")) {
    Object.assign(self, source);
    return;
  }
  for (const key of Reflect.ownKeys(source)) {
    if (Object.prototype.propertyIsEnumerable.call(source, key)) {
      assignProperty(self, key, source[key]);
    }
  }
}

// node_modules/effect/dist/internal/core.js
var EffectTypeId = `~effect/Effect`;
var ExitTypeId = `~effect/Exit`;
var effectVariance = {
  _A: identity,
  _E: identity,
  _R: identity
};
var identifier = `${EffectTypeId}/identifier`;
var args = `${EffectTypeId}/args`;
var evaluate = `${EffectTypeId}/evaluate`;
var contA = `${EffectTypeId}/successCont`;
var contE = `${EffectTypeId}/failureCont`;
var contAll = `${EffectTypeId}/ensureCont`;
var Yield = /* @__PURE__ */ Symbol.for("effect/Effect/Yield");
var PipeInspectableProto = {
  pipe() {
    return pipeArguments(this, arguments);
  },
  toJSON() {
    return {
      ...this
    };
  },
  toString() {
    return format(this.toJSON(), {
      ignoreToString: true,
      space: 2
    });
  },
  [NodeInspectSymbol]() {
    return this.toJSON();
  }
};
var StructuralProto = {
  [symbol]() {
    return structureKeys(this, Object.keys(this));
  },
  [symbol2](that) {
    const selfKeys = Object.keys(this);
    const thatKeys = Object.keys(that);
    if (selfKeys.length !== thatKeys.length)
      return false;
    for (let i = 0;i < selfKeys.length; i++) {
      if (selfKeys[i] !== thatKeys[i] || !equals(this[selfKeys[i]], that[selfKeys[i]])) {
        return false;
      }
    }
    return true;
  }
};
var EffectProto = {
  [EffectTypeId]: effectVariance,
  ...PipeInspectableProto,
  [Symbol.iterator]() {
    return new SingleShotGen(this);
  },
  toJSON() {
    return {
      _id: "Effect",
      op: this[identifier],
      ...args in this ? {
        args: this[args]
      } : undefined
    };
  }
};
var isExit = (u) => hasProperty(u, ExitTypeId);
var CauseTypeId = "~effect/Cause";
var CauseReasonTypeId = "~effect/Cause/Reason";
var isCause = (self) => hasProperty(self, CauseTypeId);
class CauseImpl {
  constructor(failures) {
    this[CauseTypeId] = CauseTypeId;
    this.reasons = failures;
  }
  pipe() {
    return pipeArguments(this, arguments);
  }
  toJSON() {
    return {
      _id: "Cause",
      reasons: this.reasons.map((f) => f.toJSON())
    };
  }
  toString() {
    return `Cause(${format(this.reasons)})`;
  }
  [NodeInspectSymbol]() {
    return this.toJSON();
  }
  [symbol2](that) {
    return isCause(that) && this.reasons.length === that.reasons.length && this.reasons.every((e, i) => equals(e, that.reasons[i]));
  }
  [symbol]() {
    return array(this.reasons);
  }
}
var annotationsMap = /* @__PURE__ */ new WeakMap;

class ReasonBase {
  [CauseReasonTypeId];
  annotations;
  _tag;
  constructor(_tag, annotations, originalError) {
    this[CauseReasonTypeId] = CauseReasonTypeId;
    this._tag = _tag;
    if (annotations !== constEmptyAnnotations && typeof originalError === "object" && originalError !== null && annotations.size > 0) {
      const prevAnnotations = annotationsMap.get(originalError);
      if (prevAnnotations) {
        annotations = new Map([...prevAnnotations, ...annotations]);
      }
      annotationsMap.set(originalError, annotations);
    }
    this.annotations = annotations;
  }
  annotate(annotations, options) {
    if (annotations.mapUnsafe.size === 0)
      return this;
    const newAnnotations = new Map(this.annotations);
    annotations.mapUnsafe.forEach((value, key) => {
      if (options?.overwrite !== true && newAnnotations.has(key))
        return;
      newAnnotations.set(key, value);
    });
    if (options?.overwrite !== true && newAnnotations.size === this.annotations.size)
      return this;
    const self = Object.assign(Object.create(Object.getPrototypeOf(this)), this);
    self.annotations = newAnnotations;
    return self;
  }
  pipe() {
    return pipeArguments(this, arguments);
  }
  toString() {
    return format(this);
  }
  [NodeInspectSymbol]() {
    return this.toString();
  }
}
var constEmptyAnnotations = /* @__PURE__ */ new Map;

class Fail extends ReasonBase {
  constructor(error, annotations = constEmptyAnnotations) {
    super("Fail", annotations, error);
    this.error = error;
  }
  toString() {
    return `Fail(${format(this.error)})`;
  }
  toJSON() {
    return {
      _tag: "Fail",
      error: this.error
    };
  }
  [symbol2](that) {
    return isFailReason(that) && equals(this.error, that.error) && equals(this.annotations, that.annotations);
  }
  [symbol]() {
    return combine(string(this._tag))(combine(hash(this.error))(hash(this.annotations)));
  }
}
var causeFromReasons = (reasons) => new CauseImpl(reasons);
var dedupeReasons = (self, that) => {
  const buckets = new Map;
  const out = [];
  for (const reason of self.concat(that)) {
    const hash2 = hash(reason);
    const bucket = buckets.get(hash2);
    if (bucket === undefined) {
      buckets.set(hash2, [reason]);
    } else if (bucket.some((previous) => equals(previous, reason))) {
      continue;
    } else {
      bucket.push(reason);
    }
    out.push(reason);
  }
  return out;
};
var causeCombine = /* @__PURE__ */ dual(2, (self, that) => {
  if (self.reasons.length === 0) {
    return that;
  } else if (that.reasons.length === 0) {
    return self;
  }
  const newCause = new CauseImpl(dedupeReasons(self.reasons, that.reasons));
  return equals(self, newCause) ? self : newCause;
});
var causeAddInterrupts = (self, interrupts) => {
  const reasons = self.reasons.slice();
  for (const reason of interrupts.reasons) {
    if (isInterruptReason(reason) && !reasons.some((r) => isInterruptReason(r) && r.fiberId === reason.fiberId && r.annotations === reason.annotations)) {
      reasons.push(reason);
    }
  }
  return reasons.length === self.reasons.length ? self : new CauseImpl(reasons);
};
var causeFail = (error) => new CauseImpl([new Fail(error)]);

class Die extends ReasonBase {
  constructor(defect, annotations = constEmptyAnnotations) {
    super("Die", annotations, defect);
    this.defect = defect;
  }
  toString() {
    return `Die(${format(this.defect)})`;
  }
  toJSON() {
    return {
      _tag: "Die",
      defect: this.defect
    };
  }
  [symbol2](that) {
    return isDieReason(that) && equals(this.defect, that.defect) && equals(this.annotations, that.annotations);
  }
  [symbol]() {
    return combine(string(this._tag))(combine(hash(this.defect))(hash(this.annotations)));
  }
}
var causeDie = (defect) => new CauseImpl([new Die(defect)]);
var causeAnnotate = /* @__PURE__ */ dual((args) => isCause(args[0]), (self, annotations, options) => {
  if (annotations.mapUnsafe.size === 0)
    return self;
  return new CauseImpl(self.reasons.map((f) => f.annotate(annotations, options)));
});
var isFailReason = (self) => self._tag === "Fail";
var isDieReason = (self) => self._tag === "Die";
var isInterruptReason = (self) => self._tag === "Interrupt";
function defaultEvaluate(_fiber) {
  return exitDie(`Effect.evaluate: Not implemented`);
}
var makePrimitiveProto = (options) => ({
  ...EffectProto,
  [identifier]: options.op,
  [evaluate]: options[evaluate] ?? defaultEvaluate,
  [contA]: options[contA],
  [contE]: options[contE],
  [contAll]: options[contAll]
});
var makePrimitive = (options) => {
  const Proto = makePrimitiveProto(options);
  const PrimitiveImpl = function(value) {
    this[args] = value;
  };
  PrimitiveImpl.prototype = Proto;
  return function(value) {
    return new PrimitiveImpl(value);
  };
};
var makeExit = (options) => {
  const Proto = {
    [ExitTypeId]: ExitTypeId,
    _tag: options.op,
    get [options.prop]() {
      return this[args];
    },
    ...makePrimitiveProto(options),
    toString() {
      return `${options.op}(${format(this[args])})`;
    },
    toJSON() {
      return {
        _id: "Exit",
        _tag: options.op,
        [options.prop]: this[args]
      };
    },
    [symbol2](that) {
      return isExit(that) && that._tag === this._tag && equals(this[args], that[args]);
    },
    [symbol]() {
      return combine(string(options.op), hash(this[args]));
    }
  };
  const ExitPrimitive = function(value) {
    this[args] = value;
  };
  ExitPrimitive.prototype = Proto;
  return function(value) {
    return new ExitPrimitive(value);
  };
};
var exitSucceed = /* @__PURE__ */ makeExit({
  op: "Success",
  prop: "value",
  [evaluate](fiber) {
    const cont = fiber.getCont(contA);
    return cont ? cont[contA](this[args], fiber, this) : fiber.yieldWith(this);
  }
});
var StackTraceKey = {
  key: "effect/Cause/StackTrace"
};
var InterruptorStackTrace = {
  key: "effect/Cause/InterruptorStackTrace"
};
var exitFailCause = /* @__PURE__ */ makeExit({
  op: "Failure",
  prop: "cause",
  [evaluate](fiber) {
    let cause = this[args];
    let annotated = false;
    if (fiber.cache.stackFrame) {
      cause = causeAnnotate(cause, {
        mapUnsafe: new Map([[StackTraceKey.key, fiber.cache.stackFrame]])
      });
      annotated = true;
    }
    let cont = fiber.getCont(contE);
    const interruptedCause = fiber._interruptedCause;
    if (interruptedCause && fiber.interruptible) {
      let skippedHandler = false;
      while (cont && fiber.interruptible) {
        skippedHandler ||= identifier in cont;
        cont = fiber.getCont(contE);
      }
      if (skippedHandler) {
        cause = causeFromReasons(cause.reasons.filter((reason) => reason._tag !== "Fail"));
      }
      cause = causeAddInterrupts(cause, interruptedCause);
      annotated = true;
    }
    return cont ? cont[contE](cause, fiber, annotated ? undefined : this) : fiber.yieldWith(annotated ? exitFailCause(cause) : this);
  }
});
var exitFail = (e) => exitFailCause(causeFail(e));
var exitDie = (defect) => exitFailCause(causeDie(defect));
var withFiber = /* @__PURE__ */ makePrimitive({
  op: "WithFiber",
  [evaluate](fiber) {
    return this[args](fiber);
  }
});
var withFiberSucceed = /* @__PURE__ */ makePrimitive({
  op: "WithFiberSucceed",
  [evaluate](fiber) {
    const value = this[args](fiber);
    const cont = fiber.getCont(contA);
    return cont ? cont[contA](value, fiber) : fiber.yieldWith(exitSucceed(value));
  }
});
var YieldableError = /* @__PURE__ */ function() {

  class YieldableError extends globalThis.Error {
  }
  const proto = /* @__PURE__ */ makePrimitiveProto({
    op: "YieldableError",
    [evaluate]() {
      return exitFail(this);
    }
  });
  delete proto.toString;
  Object.assign(YieldableError.prototype, proto);
  return YieldableError;
}();
var Error2 = /* @__PURE__ */ function() {
  const plainArgsSymbol = /* @__PURE__ */ Symbol.for("effect/Data/Error/plainArgs");
  return class Base extends YieldableError {
    constructor(args) {
      super(args?.message, args?.cause ? {
        cause: args.cause
      } : undefined);
      if (args) {
        assignProperties(this, args);
        Object.defineProperty(this, plainArgsSymbol, {
          value: args,
          enumerable: false
        });
      }
    }
    toJSON() {
      return {
        ...this[plainArgsSymbol],
        ...this
      };
    }
  };
}();
var TaggedError = (tag) => {

  class Base extends Error2 {
    _tag = tag;
  }
  Base.prototype.name = tag;
  return Base;
};
var DoneTypeId = "~effect/Cause/Done";
var isDone = (u) => hasProperty(u, DoneTypeId);
var DoneVoid = {
  [DoneTypeId]: DoneTypeId,
  _tag: "Done",
  value: undefined
};

// node_modules/effect/dist/Effectable.js
var Prototype2 = (options) => makePrimitiveProto({
  op: options.label,
  [evaluate]: options.evaluate
});

// node_modules/effect/dist/Equivalence.js
var make = (isEquivalent) => (self, that) => self === that || isEquivalent(self, that);
var isStrictEquivalent = (x, y) => x === y;
var strictEqual = () => isStrictEquivalent;
function Array_(item) {
  return make((self, that) => {
    if (self.length !== that.length)
      return false;
    for (let i = 0;i < self.length; i++) {
      if (!item(self[i], that[i]))
        return false;
    }
    return true;
  });
}

// node_modules/effect/dist/internal/option.js
var TypeId = "~effect/Option";
var CommonProto = {
  [TypeId]: {
    _A: (_) => _
  },
  ...PipeInspectableProto,
  [Symbol.iterator]() {
    return new SingleShotGen(this);
  }
};
var SomeProto = /* @__PURE__ */ Object.defineProperty(/* @__PURE__ */ Object.assign(/* @__PURE__ */ Object.create(CommonProto), {
  _tag: "Some",
  _op: "Some",
  [symbol2](that) {
    return isOption(that) && isSome(that) && equals(this.value, that.value);
  },
  [symbol]() {
    return combine(hash(this._tag))(hash(this.value));
  },
  toString() {
    return `some(${format(this.value)})`;
  },
  toJSON() {
    return {
      _id: "Option",
      _tag: this._tag,
      value: toJson(this.value)
    };
  }
}), "valueOrUndefined", {
  get() {
    return this.value;
  }
});
var NoneHash = /* @__PURE__ */ hash("None");
var NoneProto = /* @__PURE__ */ Object.assign(/* @__PURE__ */ Object.create(CommonProto), {
  _tag: "None",
  _op: "None",
  valueOrUndefined: undefined,
  [symbol2](that) {
    return isOption(that) && isNone(that);
  },
  [symbol]() {
    return NoneHash;
  },
  toString() {
    return `none()`;
  },
  toJSON() {
    return {
      _id: "Option",
      _tag: this._tag
    };
  }
});
var isOption = (input) => hasProperty(input, TypeId);
var isNone = (fa) => fa._tag === "None";
var isSome = (fa) => fa._tag === "Some";
var none = /* @__PURE__ */ Object.create(NoneProto);
var SomeImpl = function(value) {
  this.value = value;
};
SomeImpl.prototype = SomeProto;
var some = (value) => new SomeImpl(value);

// node_modules/effect/dist/internal/result.js
var TypeId2 = "~effect/Result";
var CommonProto2 = {
  [TypeId2]: {
    _A: (_) => _,
    _E: (_) => _
  },
  ...PipeInspectableProto,
  [Symbol.iterator]() {
    return new SingleShotGen(this);
  }
};
var SuccessProto = /* @__PURE__ */ Object.assign(/* @__PURE__ */ Object.create(CommonProto2), {
  _tag: "Success",
  _op: "Success",
  [symbol2](that) {
    return isResult(that) && isSuccess(that) && equals(this.success, that.success);
  },
  [symbol]() {
    return combine(hash(this._tag))(hash(this.success));
  },
  toString() {
    return `success(${format(this.success)})`;
  },
  toJSON() {
    return {
      _id: "Result",
      _tag: this._tag,
      value: toJson(this.success)
    };
  }
});
var FailureProto = /* @__PURE__ */ Object.assign(/* @__PURE__ */ Object.create(CommonProto2), {
  _tag: "Failure",
  _op: "Failure",
  [symbol2](that) {
    return isResult(that) && isFailure(that) && equals(this.failure, that.failure);
  },
  [symbol]() {
    return combine(hash(this._tag))(hash(this.failure));
  },
  toString() {
    return `failure(${format(this.failure)})`;
  },
  toJSON() {
    return {
      _id: "Result",
      _tag: this._tag,
      failure: toJson(this.failure)
    };
  }
});
var isResult = (input) => hasProperty(input, TypeId2);
var isFailure = (result) => result._tag === "Failure";
var isSuccess = (result) => result._tag === "Success";
var FailureImpl = function(failure) {
  this.failure = failure;
};
FailureImpl.prototype = FailureProto;
var fail = (failure) => new FailureImpl(failure);
var SuccessImpl = function(success) {
  this.success = success;
};
SuccessImpl.prototype = SuccessProto;
var succeed = (success) => new SuccessImpl(success);

// node_modules/effect/dist/Order.js
function make2(compare) {
  return (self, that) => self === that ? 0 : compare(self, that);
}
var Number2 = /* @__PURE__ */ make2((self, that) => {
  if (globalThis.Number.isNaN(self) && globalThis.Number.isNaN(that))
    return 0;
  if (globalThis.Number.isNaN(self))
    return -1;
  if (globalThis.Number.isNaN(that))
    return 1;
  return self < that ? -1 : 1;
});
var isLessThan = (O) => dual(2, (self, that) => O(self, that) === -1);
var isGreaterThan = (O) => dual(2, (self, that) => O(self, that) === 1);
var isLessThanOrEqualTo = (O) => dual(2, (self, that) => O(self, that) !== 1);
var isGreaterThanOrEqualTo = (O) => dual(2, (self, that) => O(self, that) !== -1);

// node_modules/effect/dist/Option.js
var none2 = () => none;
var some2 = some;
var isNone2 = isNone;
var isSome2 = isSome;
var match = /* @__PURE__ */ dual(2, (self, {
  onNone,
  onSome
}) => isNone2(self) ? onNone() : onSome(self.value));
var liftThrowable = (f) => (...a) => {
  try {
    return some2(f(...a));
  } catch {
    return none2();
  }
};
var filter = /* @__PURE__ */ dual(2, (self, predicate) => isNone2(self) ? none2() : predicate(self.value) ? some2(self.value) : none2());

// node_modules/effect/dist/Context.js
var ServiceTypeId = "~effect/Context/Service";
var Service = function() {
  function KeyClass() {}
  const self = KeyClass;
  Object.setPrototypeOf(self, ServiceProto);
  const init = (key, options) => {
    self.key = key;
    if (options?.defaultValue) {
      self[ReferenceTypeId] = ReferenceTypeId;
      self.defaultValue = options.defaultValue;
    }
    if (options?.make) {
      self.make = options.make;
    }
    if (options?.fiberCached) {
      cacheKeys.add(key);
    }
    return self;
  };
  return arguments.length > 0 ? init(arguments[0], arguments[1]) : init;
};
var ServiceProto = {
  [ServiceTypeId]: ServiceTypeId,
  .../* @__PURE__ */ Prototype2({
    label: "Service",
    evaluate(fiber) {
      return exitSucceed(get(fiber.context, this));
    }
  }),
  toJSON() {
    return {
      _id: "Service",
      key: this.key
    };
  },
  of(self) {
    return self;
  },
  context(self) {
    return make3(this, self);
  },
  use(f) {
    return withFiber((fiber) => f(get(fiber.context, this)));
  },
  useSync(f) {
    return withFiber((fiber) => exitSucceed(f(get(fiber.context, this))));
  }
};
var cacheKeys = /* @__PURE__ */ new Set;
var ReferenceTypeId = "~effect/Context/Reference";
var TypeId3 = "~effect/Context";
var FlattenAfterBaseHits = 8;
var makeImpl = (cacheRoot, base, overlay, depth, maxDepth) => {
  const self = Object.create(Proto);
  self.cacheRoot = cacheRoot ?? self;
  self.base = base;
  self.overlay = overlay;
  self.depth = depth;
  self._flat = undefined;
  self.baseHits = 0;
  self.maxDepth = maxDepth;
  return self;
};
var applyOverlays = (map, overlay) => {
  if (!overlay)
    return;
  applyOverlays(map, overlay.parent);
  map.set(overlay.key, overlay.value);
};
var flatten = (self) => {
  if (self._flat)
    return self._flat;
  if (!self.overlay)
    return self._flat = self.base;
  const map = new Map(self.base);
  applyOverlays(map, self.overlay);
  return self._flat = map;
};
var notFound = /* @__PURE__ */ Symbol();
var lookup = (self, key) => {
  const impl = self;
  for (let overlay = impl.overlay;overlay; overlay = overlay.parent) {
    if (overlay.key === key)
      return overlay.value;
  }
  const value = impl.base.get(key);
  if (value === undefined && !impl.base.has(key))
    return notFound;
  if (impl.overlay && ++impl.baseHits >= impl.base.size && impl.baseHits >= FlattenAfterBaseHits) {
    impl.base = flatten(impl);
    impl.overlay = undefined;
    impl.depth = 0;
  }
  return value;
};
var makeUnsafe = (mapUnsafe, options) => {
  const maxDepth = options?.maxDepth;
  return makeImpl(undefined, mapUnsafe, undefined, 0, Number.isInteger(maxDepth) && maxDepth >= 0 ? maxDepth : 8);
};
var Proto = {
  get mapUnsafe() {
    return flatten(this);
  },
  ...PipeInspectableProto,
  [TypeId3]: {
    _Services: (_) => _
  },
  toJSON() {
    return {
      _id: "Context",
      services: Array.from(this.mapUnsafe).map(([key, value]) => ({
        key,
        value
      }))
    };
  },
  [symbol2](that) {
    if (!isContext(that))
      return false;
    const self = this.mapUnsafe;
    const other = that.mapUnsafe;
    if (self.size !== other.size)
      return false;
    for (const [key, value] of self) {
      if (!other.has(key) || !equals(value, other.get(key)))
        return false;
    }
    return true;
  },
  [symbol]() {
    return number(this.mapUnsafe.size);
  }
};
var hasSameCache = (self, that) => self.cacheRoot === that.cacheRoot;
var isContext = (u) => hasProperty(u, TypeId3);
var isReference = (u) => !!u[ReferenceTypeId];
var empty = () => emptyContext2;
var emptyContext2 = /* @__PURE__ */ makeUnsafe(/* @__PURE__ */ new Map);
var make3 = (key, service) => makeUnsafe(new Map([[key.key, service]]));
var add = /* @__PURE__ */ dual(3, (self, key, service) => addUnsafe(self, key.key, service));
var addUnsafe = (self, key, service) => {
  const impl = self;
  const cacheRoot = cacheKeys.has(key) ? undefined : impl.cacheRoot;
  if (impl.depth >= impl.maxDepth) {
    const map = new Map(impl._flat ?? impl.base);
    if (!impl._flat)
      applyOverlays(map, impl.overlay);
    map.set(key, service);
    return makeImpl(cacheRoot, map, undefined, 0, impl.maxDepth);
  }
  return makeImpl(cacheRoot, impl.base, {
    key,
    value: service,
    parent: impl.overlay
  }, impl.depth + 1, impl.maxDepth);
};
var getOrUndefinedUnsafe = (self, key) => {
  const value = lookup(self, key);
  return value === notFound ? undefined : value;
};
var getUnsafe = /* @__PURE__ */ dual(2, (self, service) => {
  const value = lookup(self, service.key);
  if (value === notFound) {
    if (isReference(service))
      return getDefaultValue(service);
    throw serviceNotFoundError(service);
  }
  return value;
});
var get = getUnsafe;
var defaultValueCacheKey = "~effect/Context/defaultValue";
var getDefaultValue = (ref) => {
  if (defaultValueCacheKey in ref) {
    return ref[defaultValueCacheKey];
  }
  return ref[defaultValueCacheKey] = ref.defaultValue();
};
var serviceNotFoundError = (service) => {
  const error = new Error(`Service not found${service.key ? `: ${String(service.key)}` : ""}`);
  if (error.stack) {
    const lines = error.stack.split(`
`);
    lines.splice(1, 3);
    error.stack = lines.join(`
`);
  }
  return error;
};
var Reference = Service;

// node_modules/effect/dist/internal/array.js
var isArrayNonEmpty = (self) => self.length > 0;

// node_modules/effect/dist/Result.js
var succeed2 = succeed;
var fail2 = fail;
var isFailure2 = isFailure;
var isSuccess2 = isSuccess;
var map = /* @__PURE__ */ dual(2, (self, f) => isSuccess2(self) ? succeed2(f(self.success)) : self);
var match2 = /* @__PURE__ */ dual(2, (self, {
  onFailure,
  onSuccess
}) => isFailure2(self) ? onFailure(self.failure) : onSuccess(self.success));

// node_modules/effect/dist/Array.js
var Array2 = globalThis.Array;
var append = /* @__PURE__ */ dual(2, (self, last) => [...self, last]);
var isArray = Array2.isArray;
var isArrayNonEmpty2 = isArrayNonEmpty;
var isReadonlyArrayNonEmpty = isArrayNonEmpty;
var empty2 = () => [];
var map2 = /* @__PURE__ */ dual(2, (self, f) => self.map(f));

// node_modules/effect/dist/Scheduler.js
var Scheduler = /* @__PURE__ */ Reference("effect/Scheduler", {
  fiberCached: true,
  defaultValue: () => new MixedScheduler
});
var setMicrotask = (f) => {
  let cancelled = false;
  Promise.resolve().then(() => {
    if (!cancelled)
      f();
  });
  return () => {
    cancelled = true;
  };
};
var setTimer = "setImmediate" in globalThis ? (f) => {
  const timer = globalThis.setImmediate(f);
  return () => globalThis.clearImmediate(timer);
} : (f) => {
  const timer = setTimeout(f, 0);
  return () => clearTimeout(timer);
};
var setImmediate = (f) => {
  try {
    return setTimer(f);
  } catch {
    return setMicrotask(f);
  }
};

class PriorityBuckets {
  buckets = [];
  scheduleTask(task, priority) {
    const buckets = this.buckets;
    const len = buckets.length;
    let bucket;
    let index = 0;
    for (;index < len; index++) {
      if (buckets[index][0] > priority)
        break;
      bucket = buckets[index];
    }
    if (bucket && bucket[0] === priority) {
      bucket[1].push(task);
    } else if (index === len) {
      buckets.push([priority, [task]]);
    } else {
      buckets.splice(index, 0, [priority, [task]]);
    }
  }
  drain() {
    const buckets = this.buckets;
    this.buckets = [];
    return buckets;
  }
}

class MixedScheduler {
  executionMode;
  setImmediate;
  constructor(executionMode = "async", setImmediateFn) {
    this.executionMode = executionMode;
    this.setImmediate = setImmediateFn ?? (executionMode === "sync" ? setMicrotask : setImmediate);
  }
  shouldYield(fiber) {
    return fiber.currentOpCount >= fiber.cache.maxOpsBeforeYield;
  }
  makeDispatcher() {
    return new MixedSchedulerDispatcher(this.setImmediate);
  }
}

class MixedSchedulerDispatcher {
  tasks = /* @__PURE__ */ new PriorityBuckets;
  running = undefined;
  setImmediate;
  constructor(setImmediateFn = setImmediate) {
    this.setImmediate = setImmediateFn;
  }
  scheduleTask(task, priority) {
    this.tasks.scheduleTask(task, priority);
    if (this.running === undefined) {
      this.running = this.setImmediate(this.afterScheduled);
    }
  }
  afterScheduled = () => {
    this.running = undefined;
    this.runTasks();
  };
  runTasks() {
    const buckets = this.tasks.drain();
    for (let i = 0;i < buckets.length; i++) {
      const toRun = buckets[i][1];
      for (let j = 0;j < toRun.length; j++) {
        toRun[j]();
      }
    }
  }
  flush() {
    while (this.tasks.buckets.length > 0) {
      if (this.running !== undefined) {
        this.running();
        this.running = undefined;
      }
      this.runTasks();
    }
  }
}
var MaxOpsBeforeYield = /* @__PURE__ */ Reference("effect/Scheduler/MaxOpsBeforeYield", {
  fiberCached: true,
  defaultValue: () => 2048
});
var PreventSchedulerYield = /* @__PURE__ */ Reference("effect/Scheduler/PreventSchedulerYield", {
  fiberCached: true,
  defaultValue: () => false
});

// node_modules/effect/dist/Data.js
var Class2 = class extends Class {
  constructor(props) {
    super();
    if (props) {
      assignProperties(this, props);
    }
  }
};
var TaggedError2 = TaggedError;

// node_modules/effect/dist/encoding/EncodingError.js
var EncodingErrorTypeId = "~effect/encoding/EncodingError";

class EncodingError extends (/* @__PURE__ */ TaggedError2("EncodingError")) {
  [EncodingErrorTypeId] = EncodingErrorTypeId;
}

// node_modules/effect/dist/Tracer.js
var ParentSpanKey = "effect/Tracer/ParentSpan";
var TracerKey = "effect/Tracer";

// node_modules/effect/dist/internal/metric.js
var FiberRuntimeMetricsKey = "effect/Metric/FiberRuntimeMetrics";

// node_modules/effect/dist/internal/references.js
var CurrentStackFrame = /* @__PURE__ */ Reference("effect/References/CurrentStackFrame", {
  fiberCached: true,
  defaultValue: constUndefined
});
var TracerEnabled = /* @__PURE__ */ Reference("effect/References/TracerEnabled", {
  fiberCached: true,
  defaultValue: constTrue
});
var CurrentLogLevel = /* @__PURE__ */ Reference("effect/References/CurrentLogLevel", {
  fiberCached: true,
  defaultValue: () => "Info"
});
var MinimumLogLevel = /* @__PURE__ */ Reference("effect/References/MinimumLogLevel", {
  fiberCached: true,
  defaultValue: () => "Info"
});

// node_modules/effect/dist/internal/effect.js
class Interrupt extends ReasonBase {
  constructor(fiberId, annotations = constEmptyAnnotations) {
    super("Interrupt", annotations, "Interrupted");
    this.fiberId = fiberId;
  }
  toString() {
    return `Interrupt(${this.fiberId})`;
  }
  toJSON() {
    return {
      _tag: "Interrupt",
      fiberId: this.fiberId
    };
  }
  [symbol2](that) {
    return isInterruptReason(that) && this.fiberId === that.fiberId && this.annotations === that.annotations;
  }
  [symbol]() {
    return string(`${this._tag}:${this.fiberId}`);
  }
}
var causeInterrupt = (fiberId) => new CauseImpl([new Interrupt(fiberId)]);
var hasFails = (self) => self.reasons.some(isFailReason);
var hasDies = (self) => self.reasons.some(isDieReason);
var causeElectDefects = (self) => hasDies(self) && hasFails(self) ? causeFromReasons(self.reasons.map((reason) => reason._tag === "Fail" && !isDone(reason.error) ? new Die(reason.error, reason.annotations) : reason)) : self;
var hasInterrupts = (self) => self.reasons.some(isInterruptReason);
var causeMap = /* @__PURE__ */ dual(2, (self, f) => {
  let hasFail = false;
  const failures = self.reasons.map((failure) => {
    if (isFailReason(failure)) {
      hasFail = true;
      return new Fail(f(failure.error), failure.annotations);
    }
    return failure;
  });
  return hasFail ? causeFromReasons(failures) : self;
});
var FiberTypeId = "~effect/Fiber";
var fiberVariance = {
  _A: identity,
  _E: identity
};
var fiberIdStore = {
  id: 0
};
var AsyncResource = /* @__PURE__ */ (() => {
  try {
    return globalThis.process?.getBuiltinModule?.("node:async_hooks")?.AsyncResource;
  } catch {
    return;
  }
})();
var captureAsyncContext = () => AsyncResource === undefined ? undefined : new AsyncResource("effect/Fiber");
var getCurrentFiber = () => globalThis[currentFiberTypeId];

class FiberImpl {
  constructor(context, interruptible = true) {
    this.setContext(context);
    this.id = ++fiberIdStore.id;
    this.currentOpCount = 0;
    this.interruptible = interruptible;
    this._stack = [];
    this._observers = undefined;
    this._exit = undefined;
    this._children = undefined;
    this._interruptedCause = undefined;
    this._yielded = undefined;
    this._running = false;
    this._deferredInterrupt = false;
    this._parent = undefined;
    this._asyncContext = undefined;
    this.cache.runtimeMetrics?.recordFiberStart(this.context);
  }
  get [FiberTypeId]() {
    return fiberVariance;
  }
  get currentDispatcher() {
    return this._dispatcher ??= this.cache.scheduler.makeDispatcher();
  }
  getRef(ref) {
    return get(this.context, ref);
  }
  addObserver(cb) {
    if (this._exit) {
      cb(this._exit);
      return constVoid;
    }
    if (this._observers === undefined) {
      this._observers = [cb];
    } else {
      this._observers.push(cb);
    }
    return () => this.removeObserver(cb);
  }
  removeObserver(cb) {
    if (this._exit || this._observers === undefined)
      return;
    const index = this._observers.indexOf(cb);
    if (index >= 0) {
      this._observers.splice(index, 1);
    }
  }
  interruptUnsafe(fiberId, annotations) {
    if (this._exit) {
      return;
    }
    let cause = causeInterrupt(fiberId);
    if (this.cache.stackFrame) {
      cause = causeAnnotate(cause, make3(StackTraceKey, this.cache.stackFrame));
    }
    if (annotations) {
      cause = causeAnnotate(cause, annotations);
    }
    this._interruptedCause = this._interruptedCause ? causeAddInterrupts(this._interruptedCause, cause) : cause;
    if (this.interruptible) {
      if (this._running) {
        this._deferredInterrupt = true;
      } else {
        this.evaluate(failCause(this._interruptedCause));
      }
    }
  }
  pollUnsafe() {
    return this._exit;
  }
  evaluate(effect) {
    if (this._exit) {
      return;
    } else if (this._asyncContext !== undefined) {
      const asyncContext = this._asyncContext;
      this._asyncContext = undefined;
      try {
        return asyncContext.runInAsyncScope(this.evaluate, this, effect);
      } finally {
        asyncContext.emitDestroy();
      }
    } else if (this._yielded !== undefined) {
      const yielded = this._yielded;
      this._yielded = undefined;
      yielded();
    }
    const exit = this.runLoop(effect);
    if (exit === Yield) {
      this._asyncContext = captureAsyncContext();
      return;
    }
    const interruptChildren = fiberMiddleware.interruptChildren && fiberMiddleware.interruptChildren(this);
    if (interruptChildren !== undefined) {
      return this.evaluate(flatMap(interruptChildren, () => exit));
    }
    this._exit = exit;
    this.cache.runtimeMetrics?.recordFiberEnd(this.context, this._exit);
    if (this._parent) {
      this._parent._children?.delete(this);
      this._parent = undefined;
    }
    if (this._observers !== undefined) {
      const observers = this._observers;
      this._observers = undefined;
      for (let i = 0;i < observers.length; i++) {
        observers[i](exit);
      }
    }
    this._stack.length = 0;
    this._children = undefined;
    this.context = empty();
  }
  runLoop(effect) {
    const prevFiber = globalThis[currentFiberTypeId];
    globalThis[currentFiberTypeId] = this;
    const prevRunning = this._running;
    this._running = true;
    let yielding = false;
    let current = effect;
    this.currentOpCount = 0;
    try {
      while (true) {
        try {
          if (this._deferredInterrupt) {
            this._deferredInterrupt = false;
            current = failCause(this._interruptedCause);
          }
          this.currentOpCount++;
          const cache = this.cache;
          if (!yielding && !cache.preventYield && cache.scheduler.shouldYield(this)) {
            yielding = true;
            const prev = current;
            current = flatMap(yieldNow, () => prev);
          }
          current = cache.tracerContext ? cache.tracerContext(current, this) : current[evaluate](this);
          if (current === Yield) {
            const yielded = this._yielded;
            if (ExitTypeId in yielded) {
              this._deferredInterrupt = false;
              this._yielded = undefined;
              return yielded;
            } else if (this._deferredInterrupt) {
              this._yielded = undefined;
              yielded();
              continue;
            }
            return Yield;
          }
        } catch (error) {
          if (!hasProperty(current, evaluate)) {
            return exitDie(`Fiber.runLoop: Not a valid effect: ${String(current)}`);
          }
          current = exitDie(error);
        }
      }
    } finally {
      this._running = prevRunning;
      globalThis[currentFiberTypeId] = prevFiber;
    }
  }
  getCont(symbol) {
    if (this._deferredInterrupt) {
      this._deferredInterrupt = false;
      return deferredInterruptCont;
    }
    while (true) {
      const op = this._stack.pop();
      if (!op)
        return;
      const all = op[contAll];
      if (all !== undefined) {
        const cont = all.call(op, this);
        if (cont) {
          cont[symbol] = cont;
          return cont;
        }
      }
      if (op[symbol])
        return op;
    }
  }
  succeedWith(value) {
    if ((++this.currentOpCount & maxInlineSteps - 1) === 0) {
      return exitSucceed(value);
    }
    const cont = this.getCont(contA);
    return cont ? cont[contA](value, this) : this.yieldWith(exitSucceed(value));
  }
  yieldWith(value) {
    this._yielded = value;
    return Yield;
  }
  children() {
    return this._children ??= new Set;
  }
  pipe() {
    return pipeArguments(this, arguments);
  }
  setContext(context) {
    const previous = this.context;
    this.context = context;
    if (previous !== undefined && hasSameCache(previous, context))
      return;
    const root = context.cacheRoot;
    const cache = root._fiberCache ??= makeFiberContextCache(context);
    if (this.cache?.scheduler !== cache.scheduler) {
      this._dispatcher = undefined;
    }
    this.cache = cache;
  }
  get currentSpanLocal() {
    const span = this.cache.span;
    return span?._tag === "Span" ? span : undefined;
  }
}
var makeFiberContextCache = (context) => {
  const currentTracer = getOrUndefinedUnsafe(context, TracerKey);
  return {
    scheduler: get(context, Scheduler),
    tracer: currentTracer,
    tracerContext: currentTracer ? currentTracer["context"] : undefined,
    tracerEnabled: get(context, TracerEnabled),
    span: getOrUndefinedUnsafe(context, ParentSpanKey),
    logLevel: get(context, CurrentLogLevel),
    minimumLogLevel: get(context, MinimumLogLevel),
    stackFrame: get(context, CurrentStackFrame),
    runtimeMetrics: getOrUndefinedUnsafe(context, FiberRuntimeMetricsKey),
    maxOpsBeforeYield: get(context, MaxOpsBeforeYield),
    preventYield: get(context, PreventSchedulerYield)
  };
};
var deferredInterruptCont = {
  [contA](_value, fiber) {
    return failCause(fiber._interruptedCause);
  },
  [contE](_cause, fiber) {
    return failCause(fiber._interruptedCause);
  }
};
var maxInlineSteps = 32;
var fiberMiddleware = {
  interruptChildren: undefined
};
var fiberStackAnnotations = (fiber) => {
  if (!fiber.cache.stackFrame)
    return;
  const annotations = new Map;
  annotations.set(InterruptorStackTrace.key, fiber.cache.stackFrame);
  return makeUnsafe(annotations);
};
var fiberAwaitAll = (self) => callback((resume) => {
  const iter = self[Symbol.iterator]();
  const exits = [];
  let cancel = undefined;
  function loop() {
    let result = iter.next();
    while (!result.done) {
      if (result.value._exit) {
        exits.push(result.value._exit);
        result = iter.next();
        continue;
      }
      cancel = result.value.addObserver((exit) => {
        exits.push(exit);
        loop();
      });
      return;
    }
    resume(succeed3(exits));
  }
  loop();
  return sync(() => cancel?.());
});
var fiberInterruptAll = (fibers) => withFiber((parent) => {
  const annotations = fiberStackAnnotations(parent);
  let fiberArr = empty2();
  for (const fiber of fibers) {
    fiber.interruptUnsafe(parent.id, annotations);
    fiberArr.push(fiber);
  }
  return asVoid(fiberAwaitAll(fiberArr));
});
var succeed3 = exitSucceed;
var failCause = exitFailCause;
var fail3 = exitFail;
var sync = /* @__PURE__ */ makePrimitive({
  op: "Sync",
  [evaluate](fiber) {
    const thunk = this[args];
    const value = thunk();
    const cont = fiber.getCont(contA);
    return cont ? cont[contA](value, fiber) : fiber.yieldWith(exitSucceed(value));
  }
});
var suspend = /* @__PURE__ */ makePrimitive({
  op: "Suspend",
  [evaluate](_fiber) {
    const thunk = this[args];
    return thunk();
  }
});
var fromResult = /* @__PURE__ */ match2({
  onFailure: fail3,
  onSuccess: succeed3
});
var yieldNowWith = /* @__PURE__ */ makePrimitive({
  op: "Yield",
  [evaluate](fiber) {
    let resumed = false;
    fiber.currentDispatcher.scheduleTask(() => {
      if (resumed)
        return;
      fiber.evaluate(exitVoid);
    }, this[args] ?? 0);
    return fiber.yieldWith(() => {
      resumed = true;
    });
  }
});
var yieldNow = /* @__PURE__ */ yieldNowWith(0);
var failCauseSync = (evaluate) => suspend(() => failCause(evaluate()));
var die = (defect) => exitDie(defect);
var void_ = /* @__PURE__ */ succeed3(undefined);
var try_ = (options) => {
  const evaluate = typeof options === "function" ? options : options.try;
  const catcher = typeof options === "function" ? (cause) => new UnknownError(cause, "An error occurred in Effect.try") : options.catch;
  return suspend(() => {
    try {
      return succeed3(evaluate());
    } catch (err) {
      return fail3(catcher(err));
    }
  });
};
var tryPromise = (options) => {
  const f = typeof options === "function" ? options : options.try;
  const catcher = typeof options === "function" ? (cause) => new UnknownError(cause, "An error occurred in Effect.tryPromise") : options.catch;
  return callbackOptions(function(resume, signal) {
    const failWithCatch = (cause) => suspend(() => {
      try {
        return fail3(internalCall(() => catcher(cause)));
      } catch (err) {
        return die(err);
      }
    });
    try {
      f(signal).then((a) => resume(succeed3(a)), (e) => resume(failWithCatch(e)));
    } catch (err) {
      resume(failWithCatch(err));
    }
  }, f.length !== 0);
};
var callbackOptions = /* @__PURE__ */ function() {
  const Proto = /* @__PURE__ */ makePrimitiveProto({
    op: "Async",
    [evaluate](fiber) {
      let resumed = false;
      let yielded = false;
      const controller = this.withSignal ? new AbortController : undefined;
      const onCancel = this.register.call(fiber.cache.scheduler, (effect) => {
        if (resumed)
          return;
        resumed = true;
        if (yielded) {
          fiber.evaluate(effect);
        } else {
          yielded = effect;
        }
      }, controller?.signal);
      if (yielded !== false)
        return yielded;
      yielded = true;
      fiber.yieldWith(() => {
        resumed = true;
      });
      if (controller === undefined && onCancel === undefined) {
        return Yield;
      }
      fiber._stack.push(asyncFinalizer(() => {
        resumed = true;
        controller?.abort();
        return onCancel ?? exitVoid;
      }));
      return Yield;
    }
  });
  const AsyncImpl = function(register, withSignal) {
    this.register = register;
    this.withSignal = withSignal;
  };
  AsyncImpl.prototype = Proto;
  return function(register, withSignal) {
    return new AsyncImpl(register, withSignal);
  };
}();
var asyncFinalizer = /* @__PURE__ */ makePrimitive({
  op: "AsyncFinalizer",
  [contAll](fiber) {
    if (fiber.interruptible) {
      fiber.interruptible = false;
      fiber._stack.push(setInterruptibleTrue);
    }
  },
  [contE](cause, _fiber) {
    return hasInterrupts(cause) ? flatMap(combineFinalizerCause(exitFailCause(cause), this[args]()), () => failCause(cause)) : failCause(cause);
  }
});
var callback = (register) => callbackOptions(register, register.length >= 2);
var fnBody = (bodyOrOptions, pipeables) => typeof bodyOrOptions === "function" ? bodyOrOptions : pipeables.shift().bind(bodyOrOptions.self);
var defineFunctionLength = (length, fn) => Object.defineProperty(fn, "length", {
  value: length,
  configurable: true
});
var fnUntracedEager = (bodyOrOptions, ...pipeables) => {
  const body = fnBody(bodyOrOptions, pipeables);
  return defineFunctionLength(body.length, pipeables.length === 0 ? function() {
    return fromIteratorEagerUnsafe(() => body.apply(this, arguments));
  } : function() {
    let effect = fromIteratorEagerUnsafe(() => body.apply(this, arguments));
    for (const pipeable of pipeables) {
      effect = pipeable(effect, ...arguments);
    }
    return effect;
  });
};
var fromIteratorEagerUnsafe = (evaluate) => {
  try {
    const iterator = evaluate();
    let value = undefined;
    while (true) {
      const state = iterator.next(value);
      if (state.done) {
        return succeed3(state.value);
      }
      const primitive = state.value;
      if (primitive && primitive._tag === "Success") {
        value = primitive.value;
        continue;
      } else if (primitive && primitive._tag === "Failure") {
        return state.value;
      } else {
        let isFirstExecution = true;
        return suspend(() => {
          if (isFirstExecution) {
            isFirstExecution = false;
            return flatMap(state.value, (value) => fromIteratorUnsafe(iterator, value));
          } else {
            return suspend(() => fromIteratorUnsafe(evaluate()));
          }
        });
      }
    }
  } catch (error) {
    return die(error);
  }
};
var fromIteratorUnsafe = /* @__PURE__ */ function() {
  const Proto = /* @__PURE__ */ makePrimitiveProto({
    op: "Iterator",
    [contA](value, fiber) {
      const iter = this.iterator;
      while (true) {
        const state = iter.next(value);
        if (state.done)
          return succeed3(state.value);
        if (!effectIsExit(state.value)) {
          fiber._stack.push(this);
          return state.value;
        } else if (state.value._tag === "Failure") {
          return state.value;
        }
        value = state.value.value;
      }
    },
    [evaluate](fiber) {
      return this[contA](this.initial, fiber);
    }
  });
  const IteratorImpl = function(iterator, initial) {
    this.iterator = iterator;
    this.initial = initial;
  };
  IteratorImpl.prototype = Proto;
  return function(iterator, initial) {
    return new IteratorImpl(iterator, initial);
  };
}();
var evaluateCont = function(fiber) {
  fiber._stack.push(this);
  return this[args];
};
var OnSuccessProto = /* @__PURE__ */ makePrimitiveProto({
  op: "OnSuccess",
  [evaluate]: evaluateCont
});
var ContImpl = function(self, cont, payload) {
  this[args] = self;
  this[contA] = cont;
  this.payload = payload;
};
ContImpl.prototype = OnSuccessProto;
var returnPayload = function() {
  return this.payload;
};
var continuationMarksStack = /* @__PURE__ */ (() => {
  const limit = /* @__PURE__ */ getStackTraceLimit();
  if (limit === 0)
    return false;
  const marker = "~effect/Effect/stackProbe";
  const probe = {
    [marker]: function stackProbe() {
      return new Error;
    }
  };
  setStackTraceLimit(1);
  const error = /* @__PURE__ */ probe[marker]();
  setStackTraceLimit(limit);
  return error.stack?.includes("[as " + marker + "]") === true;
})();
var mapCont = function(value, fiber) {
  const f = this.payload;
  return fiber.succeedWith(continuationMarksStack ? f(value) : internalCall(() => f(value)));
};
var andThenCont = function(value) {
  const f = this.payload;
  return f(value);
};
var asVoid = (self) => new ContImpl(self, returnPayload, exitVoid);
var flatMap = /* @__PURE__ */ dual(2, (self, f) => new ContImpl(self, andThenCont, f));
var effectIsExit = (effect) => effect[ExitTypeId] !== undefined;
var flatMapEager = /* @__PURE__ */ dual(2, (self, f) => {
  if (effectIsExit(self)) {
    return self._tag === "Success" ? f(self.value) : self;
  }
  return flatMap(self, f);
});
var map3 = /* @__PURE__ */ dual(2, (self, f) => new ContImpl(self, mapCont, f));
var mapEager = /* @__PURE__ */ dual(2, (self, f) => effectIsExit(self) ? exitMap(self, f) : map3(self, f));
var mapErrorEager = /* @__PURE__ */ dual(2, (self, f) => effectIsExit(self) ? exitMapError(self, f) : mapError(self, f));
var mapBothEager = /* @__PURE__ */ dual(2, (self, options) => effectIsExit(self) ? exitMapBoth(self, options) : mapBoth(self, options));
var exitIsSuccess = (self) => self._tag === "Success";
var exitVoid = /* @__PURE__ */ exitSucceed(undefined);
var exitMap = /* @__PURE__ */ dual(2, (self, f) => self._tag === "Success" ? exitSucceed(f(self.value)) : self);
var exitMapError = /* @__PURE__ */ dual(2, (self, f) => {
  if (self._tag === "Success")
    return self;
  return exitFailCause(causeMap(self.cause, f));
});
var exitMapBoth = /* @__PURE__ */ dual(2, (self, options) => {
  if (self._tag === "Success")
    return exitSucceed(options.onSuccess(self.value));
  return exitFailCause(causeMap(self.cause, options.onFailure));
});
var catchCause = /* @__PURE__ */ dual(2, (self, f) => new OnFailureImpl(self, f.length !== 1 ? (cause) => f(cause) : f));
var OnFailureProto = /* @__PURE__ */ makePrimitiveProto({
  op: "OnFailure",
  [evaluate]: evaluateCont
});
var OnFailureImpl = function(self, f) {
  this[args] = self;
  this[contE] = f;
};
OnFailureImpl.prototype = OnFailureProto;
var mapError = /* @__PURE__ */ dual(2, (self, f) => catchCause(self, (cause) => failCause(causeMap(cause, f))));
var mapBoth = /* @__PURE__ */ dual(2, (self, options) => matchCauseEffect(self, {
  onFailure: (cause) => failCause(causeMap(cause, options.onFailure)),
  onSuccess: (a) => sync(() => options.onSuccess(a))
}));
var matchCauseEffect = /* @__PURE__ */ dual(2, (self, options) => new OnSuccessAndFailureImpl(self, options.onSuccess.length !== 1 ? (a) => options.onSuccess(a) : options.onSuccess, options.onFailure.length !== 1 ? (cause) => options.onFailure(cause) : options.onFailure));
var OnSuccessAndFailureProto = /* @__PURE__ */ makePrimitiveProto({
  op: "OnSuccessAndFailure",
  [evaluate]: evaluateCont
});
var OnSuccessAndFailureImpl = function(self, onSuccess, onFailure) {
  this[args] = self;
  this[contA] = onSuccess;
  this[contE] = onFailure;
};
OnSuccessAndFailureImpl.prototype = OnSuccessAndFailureProto;
var exit = (self) => effectIsExit(self) ? exitSucceed(self) : exitPrimitive(self);
var exitPrimitive = /* @__PURE__ */ makePrimitive({
  op: "Exit",
  [evaluate](fiber) {
    fiber._stack.push(this);
    return this[args];
  },
  [contA](value, fiber, exit) {
    return fiber.succeedWith(exit ?? exitSucceed(value));
  },
  [contE](cause, fiber, exit) {
    return fiber.succeedWith(exit ?? exitFailCause(cause));
  }
});
var combineFinalizerCause = (exit_, finalizer) => exitIsSuccess(exit_) ? finalizer : catchCause(finalizer, (cause) => failCause(causeElectDefects(causeCombine(exit_.cause, cause))));
var uninterruptible = (self) => withFiber((fiber) => {
  if (!fiber.interruptible)
    return self;
  fiber.interruptible = false;
  fiber._stack.push(setInterruptibleTrue);
  return self;
});
var setInterruptible = /* @__PURE__ */ makePrimitive({
  op: "SetInterruptible",
  [contAll](fiber) {
    fiber.interruptible = this[args];
    if (fiber._interruptedCause && fiber.interruptible) {
      return () => failCause(fiber._interruptedCause);
    }
  }
});
var setInterruptibleTrue = /* @__PURE__ */ setInterruptible(true);
var whileLoop = /* @__PURE__ */ makePrimitive({
  op: "While",
  [contA](value, fiber) {
    this[args].step(value);
    if (this[args].while()) {
      fiber._stack.push(this);
      return this[args].body();
    }
    return exitVoid;
  },
  [evaluate](fiber) {
    if (this[args].while()) {
      fiber._stack.push(this);
      return this[args].body();
    }
    return exitVoid;
  }
});
var resolveConcurrency = (concurrency) => concurrency === "unbounded" ? Number.POSITIVE_INFINITY : Math.max(1, concurrency ?? 1);
var iterateEager = () => (options) => {
  const onItem = options.onItem;
  const step = options.step;
  const resumeSequential = (state, items, index, end, effect) => flatMap(exit(effect), (itemExit) => step(state, items[index], itemExit, index) ?? runSequential(state, items, index + 1, end) ?? void_);
  const runSequential = (state, items, index = 0, end = items.length) => {
    for (;index < end; index++) {
      const item = items[index];
      const effect = onItem(state, item, index);
      if (!effectIsExit(effect)) {
        return resumeSequential(state, items, index, end, effect);
      }
      const terminal = step(state, item, effect, index);
      if (terminal)
        return terminal._tag === "Failure" ? terminal : undefined;
    }
  };
  return runSequential;
};
var iterateConcurrentImpl = (options) => {
  const onItem = options.onItem;
  const step = options.step;
  return (state, items, opts) => {
    let index = 0;
    const end = opts.end ?? items.length;
    const concurrency = opts.concurrency;
    let done = false;
    let parentFiber;
    let fibers;
    let resume;
    let terminal;
    let effect;
    const failDefect = (error) => {
      const defect = exitDie(error);
      terminal = defect;
      done = true;
      return fibers && fibers.size > 0 ? flatMap(uninterruptible(fiberInterruptAll(Array.from(fibers))), () => terminal ?? defect) : defect;
    };
    const go = () => {
      let paused = false;
      for (;!terminal && index < end; index++) {
        const item = items[index];
        const eff = effect ?? onItem(state, item, index);
        if (effectIsExit(eff)) {
          terminal = step(state, item, eff, index);
          if (terminal)
            break;
        } else if (!parentFiber) {
          return callback((cb) => {
            parentFiber = getCurrentFiber();
            fibers = new Set;
            effect = eff;
            resume = cb;
            let result;
            try {
              result = go();
            } catch (error) {
              return cb(failDefect(error));
            }
            if (result)
              return cb(result);
            return suspend(() => {
              terminal ??= exitVoid;
              return flatMap(fibers ? fiberInterruptAll(fibers) : void_, () => terminal?._tag === "Failure" ? terminal : void_);
            });
          });
        } else {
          effect = undefined;
          const fiber = forkUnsafe(parentFiber, eff, true, true, "inherit");
          if (fiber._exit) {
            terminal = step(state, item, fiber._exit, index);
            if (terminal)
              break;
            continue;
          }
          fibers.add(fiber);
          const currentIndex = index;
          fiber.addObserver((exit) => {
            fibers.delete(fiber);
            try {
              if (terminal) {
                if (exit._tag === "Failure") {
                  const reasons = exit.cause.reasons.filter((reason) => reason._tag !== "Interrupt");
                  if (reasons.length > 0) {
                    const cause = causeFromReasons(reasons);
                    terminal = exitFailCause(terminal._tag === "Failure" ? causeElectDefects(causeCombine(terminal.cause, cause)) : cause);
                  }
                }
              } else {
                const result = step(state, item, exit, currentIndex);
                if (result) {
                  terminal = result;
                  go();
                }
              }
              if (paused) {
                const eff = go();
                if (eff)
                  resume(eff);
              } else if (done && fibers.size === 0) {
                resume(terminal ?? void_);
              }
            } catch (error) {
              resume(failDefect(error));
            }
          });
          if (fibers.size < concurrency)
            continue;
          paused = true;
          index++;
          return;
        }
      }
      done = true;
      if (terminal) {
        if (fibers && fibers.size > 0) {
          const annotations = fiberStackAnnotations(parentFiber);
          fibers.forEach((f) => f.interruptUnsafe(parentFiber.id, annotations));
          return;
        }
        if (resume || terminal._tag === "Failure") {
          return terminal;
        }
      } else if (resume) {
        if (!fibers) {
          return exitVoid;
        } else if (fibers.size === 0) {
          resume(void_);
        }
      }
    };
    return go();
  };
};
var iterateConcurrent = () => (options) => iterateConcurrentImpl(options);
var forkUnsafe = (parent, effect, immediate = false, daemon = false, uninterruptible = false) => {
  const parentRuntime = parent;
  const interruptible = uninterruptible === "inherit" ? parentRuntime.interruptible : !uninterruptible;
  const child = new FiberImpl(parentRuntime.context, interruptible);
  if (!daemon) {
    parentRuntime.children().add(child);
    child._parent = parentRuntime;
  }
  if (immediate) {
    child.evaluate(effect);
  } else {
    child._asyncContext = captureAsyncContext();
    parentRuntime.currentDispatcher.scheduleTask(() => child.evaluate(effect), 0);
  }
  return child;
};
var runForkWith = (context) => (effect, options) => {
  const fiber = new FiberImpl(options?.scheduler ? add(context, Scheduler, options.scheduler) : context, options?.uninterruptible !== true);
  fiber.evaluate(effect);
  if (fiber._exit)
    return fiber;
  if (options?.signal) {
    if (options.signal.aborted) {
      fiber.interruptUnsafe();
    } else {
      const abort = () => fiber.interruptUnsafe();
      options.signal.addEventListener("abort", abort, {
        once: true
      });
      fiber.addObserver(() => options.signal.removeEventListener("abort", abort));
    }
  }
  if (options?.onFiberStart) {
    options.onFiberStart(fiber);
  }
  return fiber;
};
var runSyncExitWith = (context) => {
  const runFork = runForkWith(context);
  return (effect) => {
    if (effectIsExit(effect))
      return effect;
    const scheduler = new MixedScheduler("sync");
    const fiber = runFork(effect, {
      scheduler
    });
    fiber._dispatcher?.flush();
    return fiber._exit ?? exitDie(new AsyncFiberError(fiber));
  };
};
var runSyncExit = /* @__PURE__ */ runSyncExitWith(/* @__PURE__ */ empty());
var MAX_TIMER_MILLIS = 2 ** 31 - 1;
var IllegalArgumentErrorTypeId = "~effect/Cause/IllegalArgumentError";
class IllegalArgumentError extends (/* @__PURE__ */ TaggedError("IllegalArgumentError")) {
  [IllegalArgumentErrorTypeId] = IllegalArgumentErrorTypeId;
  constructor(message) {
    super({
      message
    });
  }
}
var AsyncFiberErrorTypeId = "~effect/Cause/AsyncFiberError";
class AsyncFiberError extends (/* @__PURE__ */ TaggedError("AsyncFiberError")) {
  [AsyncFiberErrorTypeId] = AsyncFiberErrorTypeId;
  constructor(fiber) {
    super({
      message: "An asynchronous Effect was executed with Effect.runSync",
      fiber
    });
  }
}
var UnknownErrorTypeId = "~effect/Cause/UnknownError";
class UnknownError extends (/* @__PURE__ */ TaggedError("UnknownError")) {
  [UnknownErrorTypeId] = UnknownErrorTypeId;
  constructor(cause, message) {
    super({
      message,
      cause
    });
  }
}
var LoggerTypeId = "~effect/Logger";
var LoggerProto = {
  [LoggerTypeId]: {
    _Message: identity,
    _Output: identity
  },
  pipe() {
    return pipeArguments(this, arguments);
  }
};
var colors = {
  bold: "1",
  red: "31",
  green: "32",
  yellow: "33",
  blue: "34",
  cyan: "36",
  white: "37",
  gray: "90",
  black: "30",
  bgBrightRed: "101"
};
var logLevelColors = {
  None: [],
  All: [],
  Trace: [colors.gray],
  Debug: [colors.blue],
  Info: [colors.green],
  Warn: [colors.yellow],
  Error: [colors.red],
  Fatal: [colors.bgBrightRed, colors.black]
};

// node_modules/effect/dist/Cause.js
var isFailReason2 = isFailReason;
var die2 = causeDie;
var map4 = causeMap;
var IllegalArgumentError2 = IllegalArgumentError;

// node_modules/effect/dist/Exit.js
var succeed4 = exitSucceed;
var failCause2 = exitFailCause;
var fail4 = exitFail;
var void_2 = exitVoid;
var isSuccess3 = exitIsSuccess;

// node_modules/effect/dist/internal/dateTime.js
var TypeId4 = "~effect/DateTime";
var TimeZoneTypeId = "~effect/DateTime/TimeZone";
var Proto2 = {
  [TypeId4]: TypeId4,
  pipe() {
    return pipeArguments(this, arguments);
  },
  [NodeInspectSymbol]() {
    return this.toString();
  },
  toJSON() {
    return toDateUtc(this).toJSON();
  }
};
var ProtoUtc = {
  ...Proto2,
  _tag: "Utc",
  [symbol]() {
    return number(this.epochMilliseconds);
  },
  [symbol2](that) {
    return isDateTime(that) && that._tag === "Utc" && this.epochMilliseconds === that.epochMilliseconds;
  },
  toString() {
    return `DateTime.Utc(${toDateUtc(this).toJSON()})`;
  }
};
var ProtoZoned = {
  ...Proto2,
  _tag: "Zoned",
  [symbol]() {
    return combine(number(this.epochMilliseconds))(hash(this.zone));
  },
  [symbol2](that) {
    return isDateTime(that) && that._tag === "Zoned" && this.epochMilliseconds === that.epochMilliseconds && equals(this.zone, that.zone);
  },
  toString() {
    return `DateTime.Zoned(${formatIsoZoned(this)})`;
  }
};
var ProtoTimeZone = {
  [TimeZoneTypeId]: TimeZoneTypeId,
  [NodeInspectSymbol]() {
    return this.toString();
  }
};
var ProtoTimeZoneNamed = {
  ...ProtoTimeZone,
  _tag: "Named",
  [symbol]() {
    return string(`Named:${this.id}`);
  },
  [symbol2](that) {
    return isTimeZone(that) && that._tag === "Named" && this.id === that.id;
  },
  toString() {
    return `TimeZone.Named(${this.id})`;
  },
  toJSON() {
    return {
      _id: "TimeZone",
      _tag: "Named",
      id: this.id
    };
  }
};
var ProtoTimeZoneOffset = {
  ...ProtoTimeZone,
  _tag: "Offset",
  [symbol]() {
    return string(`Offset:${this.offset}`);
  },
  [symbol2](that) {
    return isTimeZone(that) && that._tag === "Offset" && this.offset === that.offset;
  },
  toString() {
    return `TimeZone.Offset(${offsetToString(this.offset)})`;
  },
  toJSON() {
    return {
      _id: "TimeZone",
      _tag: "Offset",
      offset: this.offset
    };
  }
};
var isDateTime = (u) => hasProperty(u, TypeId4);
var isTimeZone = (u) => hasProperty(u, TimeZoneTypeId);
var isUtc = (self) => self._tag === "Utc";
var makeUtc = (epochMillis) => {
  const self = Object.create(ProtoUtc);
  self.epochMilliseconds = epochMillis;
  Object.defineProperty(self, "partsUtc", {
    value: undefined,
    enumerable: false,
    writable: true
  });
  return self;
};
var fromDateUnsafe = (date) => {
  const epochMillis = date.getTime();
  if (Number.isNaN(epochMillis)) {
    throw new IllegalArgumentError2("Invalid date");
  }
  return makeUtc(epochMillis);
};
var makeUnsafe2 = (input) => {
  if (isDateTime(input)) {
    return input;
  } else if (input instanceof Date) {
    return fromDateUnsafe(input);
  } else if (typeof input === "object") {
    if ("epochMilliseconds" in input) {
      return fromDateUnsafe(new Date(input.epochMilliseconds));
    }
    const date = new Date(0);
    setPartsDate(date, input);
    return fromDateUnsafe(date);
  } else if (typeof input === "string" && !hasZone(input)) {
    return fromDateUnsafe(new Date(input + "Z"));
  }
  return fromDateUnsafe(new Date(input));
};
var hasZone = (input) => /Z|GMT|[+-]\d{2}$|[+-]\d{2}:?\d{2}$|\]$/.test(input) || /z$|gmt$/i.test(input);
var minEpochMillis = -8640000000000000 + 12 * 60 * 60 * 1000;
var maxEpochMillis = 8640000000000000 - 14 * 60 * 60 * 1000;
var make4 = /* @__PURE__ */ liftThrowable(makeUnsafe2);
var toUtc = (self) => makeUtc(self.epochMilliseconds);
var toDateUtc = (self) => new Date(self.epochMilliseconds);
var toDate = (self) => {
  if (self._tag === "Utc") {
    return new Date(self.epochMilliseconds);
  } else if (self.zone._tag === "Offset") {
    return new Date(self.epochMilliseconds + self.zone.offset);
  } else if (self.adjustedEpochMilliseconds !== undefined) {
    return new Date(self.adjustedEpochMilliseconds);
  }
  let bc = false;
  const parts = self.zone.format.formatToParts(self.epochMilliseconds).filter((_) => {
    if (_.type === "era") {
      bc = _.value === "BC";
      return false;
    }
    return _.type !== "literal";
  });
  const year = Number(parts[2].value);
  const date = new Date(0);
  date.setUTCFullYear(bc ? 1 - year : year, Number(parts[0].value) - 1, Number(parts[1].value));
  date.setUTCHours(Number(parts[3].value), Number(parts[4].value), Number(parts[5].value), parts[6]?.type === "fractionalSecond" ? Number(parts[6].value) : (self.epochMilliseconds % 1000 + 1000) % 1000);
  self.adjustedEpochMilliseconds = date.getTime();
  return date;
};
var zonedOffset = (self) => {
  const date = toDate(self);
  return date.getTime() - toEpochMillis(self);
};
var offsetToString = (offset) => {
  const abs = Math.abs(offset);
  let hours = Math.floor(abs / (60 * 60 * 1000));
  let minutes = Math.round(abs % (60 * 60 * 1000) / (60 * 1000));
  if (minutes === 60) {
    hours += 1;
    minutes = 0;
  }
  return `${offset < 0 ? "-" : "+"}${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
};
var zonedOffsetIso = (self) => offsetToString(zonedOffset(self));
var toEpochMillis = (self) => self.epochMilliseconds;
var setPartsDate = (date, parts) => {
  if (parts.year !== undefined || parts.month !== undefined || parts.day !== undefined) {
    date.setUTCFullYear(parts.year ?? date.getUTCFullYear(), parts.month !== undefined ? parts.month - 1 : date.getUTCMonth(), parts.day ?? date.getUTCDate());
  }
  if (parts.weekDay !== undefined) {
    const diff = parts.weekDay - date.getUTCDay();
    date.setUTCDate(date.getUTCDate() + diff);
  }
  if (parts.hour !== undefined) {
    date.setUTCHours(parts.hour);
  }
  if (parts.minute !== undefined) {
    date.setUTCMinutes(parts.minute);
  }
  if (parts.second !== undefined) {
    date.setUTCSeconds(parts.second);
  }
  if (parts.millisecond !== undefined) {
    date.setUTCMilliseconds(parts.millisecond);
  }
};
var constDayMillis = 24 * 60 * 60 * 1000;
var formatIso = (self) => toDateUtc(self).toISOString();
var formatIsoOffset = (self) => {
  const date = toDate(self);
  return self._tag === "Utc" ? date.toISOString() : `${date.toISOString().slice(0, -1)}${zonedOffsetIso(self)}`;
};
var formatIsoZoned = (self) => self.zone._tag === "Offset" ? formatIsoOffset(self) : `${formatIsoOffset(self)}[${self.zone.id}]`;

// node_modules/effect/dist/String.js
var String2 = globalThis.String;
var trim = (self) => self.trim();

// node_modules/effect/dist/Effect.js
var tryPromise2 = tryPromise;
var succeed5 = succeed3;
var suspend2 = suspend;
var fail5 = fail3;
var failCauseSync2 = failCauseSync;
var die3 = die;
var try_2 = try_;
var fromResult2 = fromResult;
var flatMap2 = flatMap;
var exit2 = exit;
var catchCause2 = catchCause;
var mapError2 = mapError;
var runSyncExit2 = runSyncExit;
var mapEager2 = mapEager;
var mapErrorEager2 = mapErrorEager;
var mapBothEager2 = mapBothEager;
var flatMapEager2 = flatMapEager;
var fnUntracedEager2 = fnUntracedEager;

// node_modules/effect/dist/encoding/Base64.js
var encode = (input) => encodeBytes(typeof input === "string" ? encoder.encode(input) : input);
var decode = (str) => {
  const stripped = stripCrlf(str);
  const length = stripped.length;
  if (length % 4 !== 0) {
    return fail2(new EncodingError({
      kind: "Decode",
      module: "Base64",
      input: stripped,
      message: `Length must be a multiple of 4, but is ${length}`
    }));
  }
  const index = stripped.indexOf("=");
  if (index !== -1 && (index < length - 2 || index === length - 2 && stripped[length - 1] !== "=")) {
    return fail2(new EncodingError({
      kind: "Decode",
      module: "Base64",
      input: stripped,
      message: "Found a '=' character, but it is not at the end"
    }));
  }
  try {
    const missingOctets = stripped.endsWith("==") ? 2 : stripped.endsWith("=") ? 1 : 0;
    const result = new Uint8Array(3 * (length / 4) - missingOctets);
    for (let i = 0, j = 0;i < length; i += 4, j += 3) {
      const buffer = getCode(stripped.charCodeAt(i)) << 18 | getCode(stripped.charCodeAt(i + 1)) << 12 | getCode(stripped.charCodeAt(i + 2)) << 6 | getCode(stripped.charCodeAt(i + 3));
      result[j] = buffer >> 16;
      result[j + 1] = buffer >> 8 & 255;
      result[j + 2] = buffer & 255;
    }
    return succeed2(result);
  } catch (cause) {
    return fail2(new EncodingError({
      kind: "Decode",
      module: "Base64",
      input: stripped,
      message: cause instanceof Error ? cause.message : "Invalid input"
    }));
  }
};
var encodeBytes = (bytes) => {
  const length = bytes.length;
  const toBase64 = Uint8Array.prototype.toBase64;
  if (length >= 32 && typeof toBase64 === "function")
    return toBase64.call(bytes);
  return length < 128 ? encodeShort(bytes) : encodeLong(bytes);
};
var encodeShort = (bytes) => {
  const length = bytes.length;
  let result = "";
  let i;
  for (i = 2;i < length; i += 3) {
    result += alphabet[bytes[i - 2] >> 2];
    result += alphabet[(bytes[i - 2] & 3) << 4 | bytes[i - 1] >> 4];
    result += alphabet[(bytes[i - 1] & 15) << 2 | bytes[i] >> 6];
    result += alphabet[bytes[i] & 63];
  }
  if (i === length + 1) {
    result += alphabet[bytes[i - 2] >> 2];
    result += alphabet[(bytes[i - 2] & 3) << 4];
    result += "==";
  }
  if (i === length) {
    result += alphabet[bytes[i - 2] >> 2];
    result += alphabet[(bytes[i - 2] & 3) << 4 | bytes[i - 1] >> 4];
    result += alphabet[(bytes[i - 1] & 15) << 2];
    result += "=";
  }
  return result;
};
var encodeLong = (bytes) => {
  const length = bytes.length;
  const result = new Uint8Array(Math.ceil(length / 3) * 4);
  let i;
  let j = 0;
  for (i = 2;i < length; i += 3, j += 4) {
    result[j] = alphabetCodes[bytes[i - 2] >> 2];
    result[j + 1] = alphabetCodes[(bytes[i - 2] & 3) << 4 | bytes[i - 1] >> 4];
    result[j + 2] = alphabetCodes[(bytes[i - 1] & 15) << 2 | bytes[i] >> 6];
    result[j + 3] = alphabetCodes[bytes[i] & 63];
  }
  if (i === length + 1) {
    result[j] = alphabetCodes[bytes[i - 2] >> 2];
    result[j + 1] = alphabetCodes[(bytes[i - 2] & 3) << 4];
    result[j + 2] = paddingCode;
    result[j + 3] = paddingCode;
  }
  if (i === length) {
    result[j] = alphabetCodes[bytes[i - 2] >> 2];
    result[j + 1] = alphabetCodes[(bytes[i - 2] & 3) << 4 | bytes[i - 1] >> 4];
    result[j + 2] = alphabetCodes[(bytes[i - 1] & 15) << 2];
    result[j + 3] = paddingCode;
  }
  return decoder.decode(result);
};
var encoder = /* @__PURE__ */ new TextEncoder;
var decoder = /* @__PURE__ */ new TextDecoder;
var stripCrlf = (str) => str.replace(/[\n\r]/g, "");
var alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
var alphabetCodes = /* @__PURE__ */ encoder.encode(alphabet);
var paddingCode = 61;
var codes = /* @__PURE__ */ new Uint8Array(123).fill(255);
for (let i = 0;i < alphabet.length; i++)
  codes[/* @__PURE__ */ alphabet.charCodeAt(i)] = i;
codes[61] = 0;
var getCode = (charCode) => {
  if (charCode >= codes.length || codes[charCode] === 255) {
    throw new TypeError(`Invalid character ${String.fromCharCode(charCode)}`);
  }
  return codes[charCode];
};

// node_modules/effect/dist/encoding/Base64Url.js
var encode2 = (input) => encode(input).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
var decode2 = (str) => {
  const stripped = str.replace(/[\n\r]/g, "");
  const length = stripped.length;
  const padded = stripped.endsWith("=");
  if (padded ? length % 4 !== 0 : length % 4 === 1) {
    return fail2(new EncodingError({
      module: "Base64Url",
      kind: "Decode",
      input: stripped,
      message: padded ? `Padded length should be a multiple of 4, but is ${length}` : `Unpadded length should not be 1 more than a multiple of 4, but is ${length}`
    }));
  }
  if (!/^[-_A-Z0-9]*?={0,2}$/i.test(stripped)) {
    return fail2(new EncodingError({
      module: "Base64Url",
      kind: "Decode",
      input: stripped,
      message: "Invalid input"
    }));
  }
  let sanitized = length % 4 === 2 ? `${stripped}==` : length % 4 === 3 ? `${stripped}=` : stripped;
  sanitized = sanitized.replace(/-/g, "+").replace(/_/g, "/");
  return decode(sanitized);
};
var decodeString = (str) => map(decode2(str), (_) => decoder2.decode(_));
var decoder2 = /* @__PURE__ */ new TextDecoder;

// node_modules/effect/dist/DateTime.js
var isDateTime2 = isDateTime;
var isUtc2 = isUtc;
var makeUnsafe3 = makeUnsafe2;
var make5 = make4;
var toUtc2 = toUtc;
var toEpochMillis2 = toEpochMillis;
var formatIso2 = formatIso;

// node_modules/effect/dist/internal/schema/annotations.js
function resolve(ast) {
  return ast.checks ? ast.checks[ast.checks.length - 1].annotations : ast.annotations;
}
var STRUCTURAL_ANNOTATION_KEY = "~structural";
var SENTINELS_ANNOTATION_KEY = "~sentinels";
var CONSTRUCTOR_ANNOTATION_KEY = "~constructor";
var getExpected = /* @__PURE__ */ memoize((ast) => {
  const identifier = resolve(ast)?.identifier;
  if (typeof identifier === "string")
    return identifier;
  return ast.getExpected(getExpected);
});

// node_modules/effect/dist/internal/schema/parser.js
var missing = /* @__PURE__ */ Symbol();
var succeed6 = succeed4;
var missingExit = /* @__PURE__ */ succeed6(missing);
var sameExit = /* @__PURE__ */ succeed6(missing);
var toOption = (value) => value === missing ? none2() : some2(value);
var fromOptionExit = (option) => option._tag === "None" ? missingExit : succeed6(option.value);

// node_modules/effect/dist/SchemaIssue.js
var TypeId5 = "~effect/SchemaIssue/Issue";
function isIssue(u) {
  return hasProperty(u, TypeId5) && u[TypeId5] === TypeId5;
}
function hasInput(issue) {
  return Object.hasOwn(issue, "input");
}

class IssueNodeImpl {
  [TypeId5] = TypeId5;
  constructor(input, options) {
    if (options?.reportInput === true && input !== missing) {
      this.input = input;
    }
  }
}
var Filter = class extends IssueNodeImpl {
  _tag = "Filter";
  filter;
  issue;
  constructor(filter, issue, input, options) {
    super(input, options);
    this.filter = filter;
    this.issue = issue;
  }
};
var Encoding = class extends IssueNodeImpl {
  _tag = "Encoding";
  ast;
  issue;
  constructor(ast, issue, input, options) {
    super(input, options);
    this.ast = ast;
    this.issue = issue;
  }
};
var Pointer = class extends IssueNodeImpl {
  _tag = "Pointer";
  path;
  issue;
  constructor(path, issue) {
    super();
    this.path = path;
    this.issue = issue;
  }
};
var MissingKey = class extends IssueNodeImpl {
  _tag = "MissingKey";
  annotations;
  constructor(annotations) {
    super();
    this.annotations = annotations;
  }
};
var UnexpectedKey = class extends IssueNodeImpl {
  _tag = "UnexpectedKey";
  ast;
  constructor(ast, input, options) {
    super(input, options);
    this.ast = ast;
  }
};
var Composite = class extends IssueNodeImpl {
  _tag = "Composite";
  ast;
  issues;
  constructor(ast, issues, input, options) {
    super(input, options);
    this.ast = ast;
    this.issues = issues;
  }
};
var InvalidType = class extends IssueNodeImpl {
  _tag = "InvalidType";
  ast;
  constructor(ast, input, options) {
    super(input, options);
    this.ast = ast;
  }
};
var InvalidValue = class extends IssueNodeImpl {
  _tag = "InvalidValue";
  annotations;
  constructor(annotations, input, options) {
    super(input, options);
    this.annotations = annotations;
  }
};
var Forbidden = class extends IssueNodeImpl {
  _tag = "Forbidden";
  annotations;
  constructor(annotations, input, options) {
    super(input, options);
    this.annotations = annotations;
  }
};
var AnyOf = class extends IssueNodeImpl {
  _tag = "AnyOf";
  ast;
  issues;
  constructor(ast, issues, input, options) {
    super(input, options);
    this.ast = ast;
    this.issues = issues;
  }
};
var OneOf = class extends IssueNodeImpl {
  _tag = "OneOf";
  ast;
  successes;
  constructor(ast, successes, input, options) {
    super(input, options);
    this.ast = ast;
    this.successes = successes;
  }
};
function makeFilterIssue(entry, input, options) {
  if (isIssue(entry)) {
    return entry;
  }
  if (typeof entry === "string") {
    return new InvalidValue({
      message: entry
    }, input, options);
  }
  const inner = typeof entry.issue === "string" ? new InvalidValue({
    message: entry.issue
  }, input, options) : entry.issue;
  return new Pointer(entry.path, inner);
}
function makeSingle(out, input, options) {
  if (out === undefined) {
    return;
  }
  if (typeof out === "boolean") {
    return out ? undefined : new InvalidValue(undefined, input, options);
  }
  return makeFilterIssue(out, input, options);
}
function normalizeFilterOutput(ast, out, input, options) {
  if (Array.isArray(out)) {
    if (!isReadonlyArrayNonEmpty(out)) {
      return;
    }
    return out.length === 1 ? makeFilterIssue(out[0], input, options) : new Composite(ast, map2(out, (entry) => makeFilterIssue(entry, input, options)), input, options);
  }
  return makeSingle(out, input, options);
}
var defaultLeafHook = (issue) => {
  const message = findMessage(issue);
  if (message !== undefined)
    return message;
  switch (issue._tag) {
    case "InvalidType":
      return getExpectedMessage(getExpected(issue.ast), issue);
    case "InvalidValue": {
      const expected = findExpected(issue);
      if (expected !== undefined)
        return getExpectedMessage(expected, issue);
      const input = formatInput(issue);
      return input === undefined ? "Expected a valid value" : `Invalid data ${input}`;
    }
    case "MissingKey":
      return "Missing key";
    case "UnexpectedKey": {
      const input = formatInput(issue);
      return input === undefined ? "Expected no excess property" : `Unexpected key with value ${input}`;
    }
    case "Forbidden":
      return "Forbidden operation";
    case "OneOf": {
      const input = formatInput(issue);
      return input === undefined ? "Expected exactly one member to match" : `Expected exactly one member to match the input ${input}`;
    }
  }
};
var defaultCheckHook = (issue) => findMessage(issue) ?? findMessage(issue.issue);
function formatInput(issue) {
  return hasInput(issue) ? format(issue.input) : undefined;
}
function findExpected(issue) {
  const expected = issue.annotations?.expected;
  return typeof expected === "string" ? expected : undefined;
}
function getExpectedMessage(expected, issue) {
  const input = formatInput(issue);
  return input === undefined ? `Expected ${expected}` : `Expected ${expected}, got ${input}`;
}
function getFilterMessage(issue, checkHook) {
  const message = checkHook(issue);
  if (message !== undefined || issue.issue._tag !== "InvalidValue")
    return message;
  const expected = findExpected(issue.issue);
  return expected === undefined ? getExpectedMessage(formatCheck(issue.filter), issue) : getExpectedMessage(expected, issue.issue);
}
function formatCheck(check) {
  const expected = check.annotations?.expected;
  if (typeof expected === "string")
    return expected;
  switch (check._tag) {
    case "Filter":
      return "<filter>";
    case "FilterGroup":
      return check.checks.map((check) => formatCheck(check)).join(" & ");
  }
}
function makeFormatterDefault() {
  return (issue) => formatIssue(issue, "");
}
var defaultFormatter = /* @__PURE__ */ makeFormatterDefault();
function formatIssue(issue, path, messageOverride) {
  let message;
  switch (issue._tag) {
    case "Filter":
      return formatIssue(issue.issue, path, messageOverride ?? getFilterMessage(issue, defaultCheckHook));
    case "Encoding":
      return formatIssue(issue.issue, path, messageOverride);
    case "Pointer":
      return formatIssue(issue.issue, path + formatPath(issue.path), messageOverride);
    case "Composite":
    case "AnyOf": {
      if (issue._tag === "Composite" || issue.issues.length > 0) {
        return issue.issues.map((issue) => formatIssue(issue, path, messageOverride)).join(`
`);
      }
      message = messageOverride ?? findMessage(issue) ?? getExpectedMessage(getExpected(issue.ast), issue);
      break;
    }
    default:
      message = messageOverride ?? defaultLeafHook(issue);
      break;
  }
  return path ? `${message}
  at ${path}` : message;
}
function findMessage(issue) {
  if (issue._tag === "Pointer" || issue._tag === "Composite")
    return;
  if (issue._tag === "Encoding")
    return findMessage(issue.issue);
  const annotations = issue._tag === "Filter" ? issue.filter.annotations : ("annotations" in issue) ? issue.annotations : issue.ast.annotations;
  const message = annotations?.[issue._tag === "MissingKey" ? "messageMissingKey" : issue._tag === "UnexpectedKey" ? "messageUnexpectedKey" : "message"];
  if (typeof message === "string")
    return message;
}

// node_modules/effect/dist/internal/schema/cause.js
function getSchemaIssue(cause) {
  let issue;
  for (const reason of cause.reasons) {
    if (!isFailReason2(reason) || !isIssue(reason.error)) {
      return;
    }
    issue ??= reason.error;
  }
  return issue;
}
function getSchemaIssueOrThrow(cause, message) {
  const issue = getSchemaIssue(cause);
  if (issue === undefined) {
    throw new Error(message, {
      cause
    });
  }
  return issue;
}

// node_modules/effect/dist/SchemaGetter.js
var makeGetter = (fields) => Object.assign(Object.create(Prototype), fields);
function fail6(f) {
  return transformOptionalEffect((oe, options) => fail5(f(oe, options)));
}
function forbidden(message) {
  return fail6((oe, options) => {
    const annotations = {
      message: message(oe)
    };
    return isSome2(oe) ? new Forbidden(annotations, oe.value, options) : new Forbidden(annotations);
  });
}
var forbiddenEncoding = /* @__PURE__ */ forbidden(() => "Encoding is not supported");
var passthrough_ = /* @__PURE__ */ makeGetter({
  _tag: "Passthrough"
});
function passthrough() {
  return passthrough_;
}
function transform(f) {
  return makeGetter({
    _tag: "Transform",
    transform: f
  });
}
function transformEffect(f) {
  return makeGetter({
    _tag: "TransformEffect",
    transform: f
  });
}
function transformOptional(f) {
  return makeGetter({
    _tag: "TransformOptional",
    transform: f
  });
}
function transformOptionalEffect(f) {
  return makeGetter({
    _tag: "TransformOptionalEffect",
    transform: f
  });
}
function String3() {
  return transform(globalThis.String);
}
function Number3() {
  return transform(globalThis.Number);
}
function trim2() {
  return transform(trim);
}
function parseJson(options) {
  return transformEffect((input, parseOptions) => try_2({
    try: () => JSON.parse(input, options?.reviver),
    catch: () => new InvalidValue({
      expected: "a valid JSON string"
    }, input, parseOptions)
  }));
}
function stringifyJson(options) {
  return transformEffect((input, parseOptions) => try_2({
    try: () => {
      const output = JSON.stringify(input, options?.replacer, options?.space);
      if (output === undefined) {
        throw new TypeError("Value cannot be represented as JSON");
      }
      return output;
    },
    catch: () => new InvalidValue({
      expected: "a JSON-serializable value"
    }, input, parseOptions)
  }));
}
function encodeBase64() {
  return transform(encode);
}
function decodeBase64() {
  return transformEffect((input, options) => mapErrorEager2(fromResult2(decode(input)), () => new InvalidValue({
    expected: "a valid Base64 string"
  }, input, options)));
}

// node_modules/effect/dist/internal/schema/content.js
var ContentTypeId = /* @__PURE__ */ Symbol.for("~effect/Schema/content");
function setContent(operation, content) {
  Object.defineProperty(operation, ContentTypeId, {
    value: content
  });
  return operation;
}

// node_modules/effect/dist/SchemaTransformation.js
var TypeId6 = "~effect/SchemaTransformation/Transformation";
var Transformation = class extends Class {
  [TypeId6] = TypeId6;
  _tag = "Transformation";
  decode;
  encode;
  constructor(decode, encode) {
    super();
    this.decode = decode;
    this.encode = encode;
  }
  flip() {
    return new Transformation(this.encode, this.decode);
  }
};
function isTransformation(u) {
  return hasProperty(u, TypeId6) && u[TypeId6] === TypeId6;
}
var makeTransformation = (options) => {
  if (isTransformation(options)) {
    return options;
  }
  return new Transformation(options.decode, options.encode);
};
function transformEffect2(options) {
  return new Transformation(transformEffect(options.decode), transformEffect(options.encode));
}
function transform2(options) {
  return new Transformation(transform(options.decode), transform(options.encode));
}
function trim3() {
  return new Transformation(trim2(), passthrough());
}
var passthrough_2 = /* @__PURE__ */ new Transformation(/* @__PURE__ */ passthrough(), /* @__PURE__ */ passthrough());
function passthrough2() {
  return passthrough_2;
}
var numberFromString = /* @__PURE__ */ new Transformation(/* @__PURE__ */ Number3(), /* @__PURE__ */ String3());
var isJsonError = (input) => isObject(input) && typeof input["message"] === "string";
var decodeJsonError = (input) => {
  const hasCause = Object.hasOwn(input, "cause");
  const err = hasCause ? new Error(input.message, {
    cause: decodeDefect(input.cause)
  }) : new Error(input.message);
  if (typeof input.name === "string" && input.name !== "Error")
    err.name = input.name;
  if (typeof input.stack === "string")
    err.stack = input.stack;
  return err;
};
var encodeUnknownAsJson = (input) => {
  try {
    const json = formatJson(input);
    return json === undefined ? format(input) : JSON.parse(json);
  } catch {
    return format(input);
  }
};
var encodeJsonError = (input, options, encodeDefect) => {
  const encoded = {
    name: input.name,
    message: typeof input.message === "string" ? input.message : ""
  };
  if (options?.includeStack && typeof input.stack === "string") {
    encoded.stack = input.stack;
  }
  if (!options?.excludeCause && input.cause !== undefined) {
    encoded.cause = encodeDefect(input.cause);
  }
  return encoded;
};
var makeEncodeDefect = (options) => {
  const seen = new WeakSet;
  const encode = (input) => {
    if (isError(input)) {
      if (seen.has(input)) {
        return "[Circular]";
      }
      seen.add(input);
      const encoded = encodeJsonError(input, options, encode);
      seen.delete(input);
      return encoded;
    }
    return encodeUnknownAsJson(input);
  };
  return encode;
};
var decodeDefect = (input) => isJsonError(input) ? decodeJsonError(input) : input;
var defectFromJson = (options) => transform2({
  decode: decodeDefect,
  encode: makeEncodeDefect(options)
});
var urlFromString = /* @__PURE__ */ transformEffect2({
  decode: (s, options) => URL.canParse(s) ? succeed5(new URL(s)) : fail5(new InvalidValue({
    expected: "a valid URL string"
  }, s, options)),
  encode: (url) => succeed5(url.href)
});
var uint8ArrayFromBase64String = /* @__PURE__ */ new Transformation(/* @__PURE__ */ decodeBase64(), /* @__PURE__ */ encodeBase64());
function fromJsonString(options) {
  return new Transformation(parseJson(options ?? {}), setContent(stringifyJson(options), {
    mediaType: "application/json",
    preserveSchema: options?.reviver === undefined && options?.replacer === undefined
  }));
}

// node_modules/effect/dist/SchemaAST.js
function makeGuard(tag) {
  return (ast) => ast._tag === tag;
}
var isDeclaration = /* @__PURE__ */ makeGuard("Declaration");
var isNever2 = /* @__PURE__ */ makeGuard("Never");
var isLiteral = /* @__PURE__ */ makeGuard("Literal");
var isUniqueSymbol = /* @__PURE__ */ makeGuard("UniqueSymbol");
var isArrays = /* @__PURE__ */ makeGuard("Arrays");
var isObjects = /* @__PURE__ */ makeGuard("Objects");
var isUnion = /* @__PURE__ */ makeGuard("Union");
var isSuspend = /* @__PURE__ */ makeGuard("Suspend");
var Link = class {
  to;
  transformation;
  constructor(to, transformation) {
    this.to = to;
    this.transformation = transformation;
  }
};
var defaultParseOptions = {};
var Context = class {
  isOptional;
  isMutable;
  constructorDefault;
  annotations;
  constructor(isOptional, isMutable, constructorDefault = undefined, annotations = undefined) {
    this.isOptional = isOptional;
    this.isMutable = isMutable;
    this.constructorDefault = constructorDefault;
    this.annotations = annotations;
  }
};
var TypeId7 = "~effect/Schema";

class ASTNodeImpl {
  [TypeId7] = TypeId7;
  annotations;
  checks;
  encoding;
  context;
  constructor(annotations = undefined, checks = undefined, encoding = undefined, context = undefined) {
    this.annotations = annotations;
    this.checks = checks;
    this.encoding = encoding;
    this.context = context;
  }
  toString() {
    return `<${this._tag}>`;
  }
}
var Declaration = class extends ASTNodeImpl {
  _tag = "Declaration";
  typeParameters;
  run;
  encodingChecks;
  encodingRun;
  constructor(typeParameters, run, annotations, checks, encoding, context, encodingChecks, encodingRun) {
    super(annotations, checks, encoding, context);
    this.typeParameters = typeParameters;
    this.run = run;
    this.encodingChecks = encodingChecks;
    this.encodingRun = encodingRun;
  }
  getParser() {
    let run;
    return (input, options) => {
      if (input === missing)
        return missingExit;
      run ??= this.run(this.typeParameters);
      try {
        return run(input, this, options);
      } catch (error) {
        return die3(error);
      }
    };
  }
  _rebuild(recur, checks, encodingChecks, run, encodingRun) {
    const tps = mapOrSame(this.typeParameters, recur);
    return tps === this.typeParameters && checks === this.checks && encodingChecks === this.encodingChecks && run === this.run && encodingRun === this.encodingRun ? this : new Declaration(tps, run, this.annotations, checks, undefined, this.context, encodingChecks, encodingRun);
  }
  recur(recur) {
    return this._rebuild(recur, this.checks, this.encodingChecks, this.run, this.encodingRun);
  }
  flip(recur) {
    return this._rebuild(recur, this.encodingChecks, this.checks, this.encodingRun ?? this.run, this.run);
  }
  getExpected() {
    const expected = this.annotations?.expected;
    if (typeof expected === "string")
      return expected;
    return "<Declaration>";
  }
};
var Null = class extends ASTNodeImpl {
  _tag = "Null";
  getParser() {
    return fromConst(this, null);
  }
  getExpected() {
    return "null";
  }
};
var null_ = /* @__PURE__ */ new Null;
var Undefined = class extends ASTNodeImpl {
  _tag = "Undefined";
  getParser() {
    return fromConst(this, undefined);
  }
  toCodecJson() {
    return replaceEncoding(this, [undefinedToNull]);
  }
  getExpected() {
    return "undefined";
  }
};
var undefinedToNull = /* @__PURE__ */ new Link(null_, /* @__PURE__ */ new Transformation(/* @__PURE__ */ transform(() => {
  return;
}), /* @__PURE__ */ transform(() => null)));
var undefined_2 = /* @__PURE__ */ new Undefined;
var Any = class extends ASTNodeImpl {
  _tag = "Any";
  getParser() {
    return fromRefinement(this, isUnknown);
  }
  getExpected() {
    return "any";
  }
};
var any = /* @__PURE__ */ new Any;
var Unknown = class extends ASTNodeImpl {
  _tag = "Unknown";
  getParser() {
    return fromRefinement(this, isUnknown);
  }
  getExpected() {
    return "unknown";
  }
};
var unknown = /* @__PURE__ */ new Unknown;
function formatTemplateLiteralPath(path) {
  return typeof path === "number" ? `parts[${path}]` : path;
}
function isTemplateLiteralPart(ast, path, validated) {
  if (validated.has(ast))
    return true;
  if (ast.encoding) {
    throw new Error(`TemplateLiteral parts cannot have an encoding at ${formatTemplateLiteralPath(path)}`);
  }
  let valid;
  switch (ast._tag) {
    case "String":
    case "Number":
    case "BigInt":
      valid = true;
      break;
    case "Literal":
      valid = !ast.checks;
      break;
    case "TemplateLiteral": {
      const currentPath = formatTemplateLiteralPath(path);
      valid = !ast.checks && ast.parts.every((part, index) => isTemplateLiteralPart(part, `${currentPath}.parts[${index}]`, validated));
      break;
    }
    case "Union": {
      const currentPath = formatTemplateLiteralPath(path);
      valid = !ast.checks && ast.types.every((part, index) => isTemplateLiteralPart(part, `${currentPath}.types[${index}]`, validated));
      break;
    }
    default:
      return false;
  }
  if (valid)
    validated.add(ast);
  return valid;
}
var TemplateLiteral = class extends ASTNodeImpl {
  _tag = "TemplateLiteral";
  parts;
  encodedParts;
  literals;
  suffixLengths;
  constructor(parts, annotations, checks, encoding, context) {
    super(annotations, checks, encoding, context);
    const encodedParts = [];
    const literals = [];
    const validated = new Set;
    for (let index = 0;index < parts.length; index++) {
      const part = parts[index];
      if (!isTemplateLiteralPart(part, index, validated)) {
        throw new Error(`Invalid TemplateLiteral part ${part._tag}`);
      }
      encodedParts.push(part);
      literals.push(part._tag === "Literal" ? globalThis.String(part.literal) : undefined);
    }
    const suffixLengths = new Array(encodedParts.length + 1);
    suffixLengths[encodedParts.length] = 0;
    for (let i = encodedParts.length - 1;i >= 0; i--) {
      suffixLengths[i] = suffixLengths[i + 1] + (literals[i]?.length ?? 0);
    }
    this.parts = parts;
    this.encodedParts = encodedParts;
    this.literals = literals;
    this.suffixLengths = suffixLengths;
  }
  getParser(compile) {
    const tuple = new Arrays(false, this.parts.map(partFromString), []);
    const parser = compile(decodeTo(string2, tuple, templateLiteralTransformation(this)));
    return (input, options) => {
      if (input === missing)
        return missingExit;
      const result = parser(input, options);
      if (result._tag === "Success") {
        return sameExit;
      }
      return mapBothEager2(result, {
        onSuccess: () => input,
        onFailure: (issue) => new Composite(this, [issue], input, options)
      });
    };
  }
  getExpected() {
    return "string";
  }
  matchPart(s, options) {
    return segmentTemplateLiteralParts(this, s, options) === undefined ? undefined : s;
  }
};
function templateLiteralTransformation(template) {
  return new Transformation(transformEffect((s, options) => {
    const segments = segmentTemplateLiteralParts(template, s, options);
    if (segments)
      return succeed5(segments);
    return fail5(new InvalidValue({
      expected: "a string matching template literal parts"
    }, s, options));
  }), transform((parts) => parts.join("")));
}
var Literal = class extends ASTNodeImpl {
  _tag = "Literal";
  literal;
  constructor(literal, annotations, checks, encoding, context) {
    super(annotations, checks, encoding, context);
    if (typeof literal === "number" && !globalThis.Number.isFinite(literal)) {
      throw new Error(`A numeric literal must be finite, got ${format(literal)}`);
    }
    this.literal = literal;
  }
  getParser() {
    return fromConst(this, this.literal);
  }
  matchPart(s, _options) {
    return s === globalThis.String(this.literal) ? this.literal : undefined;
  }
  toCodecJson() {
    return typeof this.literal === "bigint" ? literalToString(this) : this;
  }
  toCodecStringTree() {
    return typeof this.literal === "string" ? this : literalToString(this);
  }
  getExpected() {
    return typeof this.literal === "string" ? JSON.stringify(this.literal) : globalThis.String(this.literal);
  }
};
function literalToString(ast) {
  const literalAsString = globalThis.String(ast.literal);
  return replaceEncoding(ast, [new Link(new Literal(literalAsString), new Transformation(transform(() => ast.literal), transform(() => literalAsString)))]);
}
var String4 = class extends ASTNodeImpl {
  _tag = "String";
  getParser() {
    return fromRefinement(this, isString);
  }
  matchPart(s, options) {
    const checks = this.checks;
    return checks && !options.disableChecks && collectIssues(checks, s, undefined, this, options) ? undefined : s;
  }
  getExpected() {
    return "string";
  }
};
var string2 = /* @__PURE__ */ new String4;
var Number4 = class extends ASTNodeImpl {
  _tag = "Number";
  getParser() {
    return fromRefinement(this, isNumber);
  }
  matchKey(s, options) {
    return this._match(isStringNumberRegExp, s, options);
  }
  matchPart(s, options) {
    return this._match(isStringFiniteRegExp, s, options);
  }
  _match(regexp, s, options) {
    if (!regexp.test(s))
      return;
    const value = globalThis.Number(s);
    if (options.disableChecks || !this.checks)
      return value;
    return collectIssues(this.checks, value, undefined, this, options) ? undefined : value;
  }
  toCodecJson() {
    if (this.checks && (hasCheck(this.checks, "effect/schema/isFinite") || hasCheck(this.checks, "effect/schema/isInt"))) {
      return this;
    }
    return replaceEncoding(this, [numberToJson]);
  }
  toCodecStringTree() {
    if (this.toCodecJson() === this) {
      return replaceEncoding(this, [finiteToString]);
    }
    return replaceEncoding(this, [numberToString]);
  }
  getExpected() {
    return "number";
  }
};
function hasCheck(checks, id) {
  return checks.some((check) => check.annotations?.representation?.id === id || check._tag === "FilterGroup" && hasCheck(check.checks, id));
}
var number2 = /* @__PURE__ */ new Number4;
var Boolean2 = class extends ASTNodeImpl {
  _tag = "Boolean";
  getParser() {
    return fromRefinement(this, isBoolean);
  }
  getExpected() {
    return "boolean";
  }
};
var boolean = /* @__PURE__ */ new Boolean2;
var Arrays = class extends ASTNodeImpl {
  _tag = "Arrays";
  isMutable;
  elements;
  rest;
  encodingChecks;
  constructor(isMutable, elements, rest, annotations, checks, encoding, context, encodingChecks) {
    super(annotations, checks, encoding, context);
    this.isMutable = isMutable;
    this.elements = elements;
    this.rest = rest;
    this.encodingChecks = encodingChecks;
    let hasOptional = false;
    for (let i = 0;i < elements.length; i++) {
      if (isOptional(elements[i])) {
        hasOptional = true;
      } else if (hasOptional) {
        throw new Error("A required element cannot follow an optional element. ts(1257)");
      }
    }
    if (hasOptional && rest.length > 1) {
      throw new Error("A required element cannot follow an optional element. ts(1257)");
    }
    for (let i = 1;i < rest.length; i++) {
      if (isOptional(rest[i])) {
        throw new Error("An optional element cannot follow a rest element. ts(1266)");
      }
    }
  }
  getParser(compile, compileField = compile) {
    const ast = this;
    let elements;
    let rest;
    const elementLen = ast.elements.length;
    const tailLen = Math.max(0, ast.rest.length - 1);
    function getParser(tailThreshold, index) {
      if (index < elementLen) {
        return elements[index];
      } else if (index >= tailThreshold) {
        return rest[index - tailThreshold + 1];
      }
      return rest[0];
    }
    const finish = (state) => {
      const {
        input,
        len,
        options
      } = state;
      if (ast.rest.length === 0 && len > elementLen) {
        for (let i = elementLen;i < len; i++) {
          const unexpected = new UnexpectedKey(ast, input[i], options);
          const issue = new Pointer([i], unexpected);
          if (options.errors === "all") {
            if (state.issues)
              state.issues.push(issue);
            else
              state.issues = [issue];
          } else {
            return fail5(new Composite(ast, [issue], input, options));
          }
        }
      }
      if (state.issues) {
        return fail5(new Composite(ast, state.issues, input, options));
      }
      return succeed6(state.output);
    };
    const parse = (input, options) => {
      const len = input.length;
      const state = {
        ast,
        getParser,
        input,
        len,
        tailThreshold: Math.max(elementLen, len - tailLen),
        output: [],
        issues: undefined,
        options
      };
      const end = ast.rest.length === 0 ? elementLen : Math.max(len, elementLen + tailLen);
      const concurrency = options.concurrency === undefined ? 1 : resolveConcurrency(options.concurrency);
      const eff = concurrency === 1 ? parseArray(state, input, 0, end) : parseArrayConcurrent(state, input, {
        concurrency,
        end
      });
      if (!eff)
        return finish(state);
      if (effectIsExit(eff))
        return flatMapEager2(eff, () => finish(state));
      let first = true;
      return suspend2(() => {
        if (!first)
          return parse(input, options);
        first = false;
        return flatMap2(eff, () => finish(state));
      });
    };
    return (input, options) => {
      if (input === missing)
        return missingExit;
      try {
        if (!Array.isArray(input)) {
          return fail5(new InvalidType(ast, input, options));
        }
        if (!elements) {
          elements = ast.elements.map((ast) => ({
            ast,
            parser: compileField(ast)
          }));
          rest = ast.rest.map((ast) => ({
            ast,
            parser: compileField(ast)
          }));
        }
        return parse(input, options);
      } catch (error) {
        return die3(error);
      }
    };
  }
  _rebuild(recur, checks, encodingChecks) {
    const elements = mapOrSame(this.elements, recur);
    const rest = mapOrSame(this.rest, recur);
    return elements === this.elements && rest === this.rest && checks === this.checks && encodingChecks === this.encodingChecks ? this : new Arrays(this.isMutable, elements, rest, this.annotations, checks, undefined, this.context, encodingChecks);
  }
  recur(recur) {
    return this._rebuild(recur, this.checks, this.encodingChecks);
  }
  flip(recur) {
    return this._rebuild(recur, this.encodingChecks, this.checks);
  }
  getExpected() {
    return "array";
  }
};
function stepArray(s, item, exit, i) {
  if (exit._tag === "Failure") {
    return wrapPropertyKeyIssue(s, s.ast, i, exit);
  }
  const value = exit === sameExit ? item : exit[args];
  if (value !== missing) {
    s.output[i] = value;
  } else {
    const p = s.getParser(s.tailThreshold, i);
    if (isOptional(p.ast))
      return;
    const issue = new Pointer([i], new MissingKey(p.ast.context?.annotations));
    if (s.options.errors === "all") {
      if (s.issues)
        s.issues.push(issue);
      else
        s.issues = [issue];
    } else {
      return fail4(new Composite(s.ast, [issue], s.input, s.options));
    }
  }
}
var parseArrayOptions = {
  onItem(s, item, i) {
    const value = i < s.len ? item : missing;
    return s.getParser(s.tailThreshold, i).parser(value, s.options);
  },
  step: stepArray
};
var parseArray = /* @__PURE__ */ iterateEager()(parseArrayOptions);
var parseArrayConcurrent = /* @__PURE__ */ iterateConcurrent()(parseArrayOptions);
var wrapPropertyKeyIssue = (s, ast, key, exit) => {
  if (exit.cause.reasons.length === 0) {
    return exit;
  }
  const issue = getSchemaIssue(exit.cause);
  if (issue === undefined) {
    return failCause2(map4(exit.cause, (issue) => new Composite(ast, [new Pointer([key], issue)], s.input, s.options)));
  }
  const pointer = new Pointer([key], issue);
  if (s.options.errors === "all") {
    if (s.issues)
      s.issues.push(pointer);
    else
      s.issues = [pointer];
  } else {
    return fail4(new Composite(ast, [pointer], s.input, s.options));
  }
};
var FINITE_PATTERN = "[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)(?:[Ee][+-]?\\d+)?";
function getIndexSignatureKeys(input, parameter, options = defaultParseOptions) {
  let stringKeys;
  let symbolKeys;
  function go(parameter) {
    switch (parameter._tag) {
      case "String":
      case "TemplateLiteral":
        return (stringKeys ??= Object.keys(input)).filter((k) => parameter.matchPart(k, options) !== undefined);
      case "Number":
        return (stringKeys ??= Object.keys(input)).filter((k) => parameter.matchKey(k, options) !== undefined);
      case "Symbol":
        return (symbolKeys ??= Object.getOwnPropertySymbols(input)).filter((k) => Object.prototype.propertyIsEnumerable.call(input, k) && parameter.matchKey(k, options) !== undefined);
      case "Union":
        return [...new Set(parameter.types.flatMap(go))];
      default:
        return [];
    }
  }
  return go(parameterFromPropertyKey(toEncoded(parameter)));
}
var PropertySignature = class {
  name;
  type;
  constructor(name, type) {
    this.name = name;
    this.type = type;
  }
};
function isIndexSignatureParameterSide(ast) {
  switch (ast._tag) {
    case "String":
    case "Number":
    case "Symbol":
    case "TemplateLiteral":
      return true;
    case "Union":
      return ast.types.every(isIndexSignatureParameterSide);
    default:
      return false;
  }
}
function isIndexSignatureParameterEncodedSide(ast) {
  const encoded = getLastEncoding(ast);
  switch (encoded._tag) {
    case "String":
    case "Number":
    case "Symbol":
    case "TemplateLiteral":
      return true;
    case "Union":
      return encoded.types.every(isIndexSignatureParameterEncodedSide);
    default:
      return false;
  }
}
function isIndexSignatureParameter(ast) {
  return isIndexSignatureParameterSide(ast) && isIndexSignatureParameterEncodedSide(ast);
}
var IndexSignature = class {
  parameter;
  type;
  constructor(parameter, type) {
    if (!isIndexSignatureParameter(parameter)) {
      throw new Error(`Invalid index signature parameter ${parameter._tag}`);
    }
    this.parameter = parameter;
    this.type = type;
    if (isOptional(type) || type.encoding !== undefined && isOptional(toEncoded(type))) {
      throw new Error("Cannot use `Schema.optionalKey` or `Schema.optional` with index signatures. Index signatures already allow keys to be absent; use `Schema.UndefinedOr` to allow `undefined` values.");
    }
  }
};
var Objects = class extends ASTNodeImpl {
  _tag = "Objects";
  propertySignatures;
  indexSignatures;
  encodingChecks;
  constructor(propertySignatures, indexSignatures, annotations, checks, encoding, context, encodingChecks) {
    super(annotations, checks, encoding, context);
    this.propertySignatures = propertySignatures;
    this.indexSignatures = indexSignatures;
    this.encodingChecks = encodingChecks;
  }
  getParser(compile, compileField = compile) {
    const ast = this;
    const hasProperties = ast.propertySignatures.length;
    const indexCount = ast.indexSignatures.length;
    if (!hasProperties && !indexCount) {
      return fromRefinement(ast, isNotNullish);
    }
    let properties;
    let indexes;
    const compileMembers = () => {
      if (!properties) {
        properties = ast.propertySignatures.map((ps) => ({
          parser: compileField(ps.type),
          name: ps.name,
          type: ps.type
        }));
        indexes = indexCount ? ast.indexSignatures.map((is) => ({
          is,
          parserKey: compile(parameterFromPropertyKey(is.parameter)),
          parserValue: compileField(is.type)
        })) : undefined;
      }
      return properties;
    };
    const makeFallback = () => {
      const expectedKeys = new Set(ast.propertySignatures.map((ps) => typeof ps.name === "number" ? globalThis.String(ps.name) : ps.name));
      const finishIndex = (s, key, k2, inputValue, exitValue) => {
        if (exitValue._tag === "Failure") {
          return wrapPropertyKeyIssue(s, ast, key, exitValue) ?? void_2;
        }
        const value = exitValue === sameExit ? inputValue : exitValue[args];
        if (k2 !== missing && value !== missing) {
          if (hasProperties && (expectedKeys.has(key) || expectedKeys.has(typeof k2 === "number" ? globalThis.String(k2) : k2)))
            return void_2;
          assignProperty(s.out, k2, value);
        }
        return void_2;
      };
      const parseIndex = (s, key, index, exitKey) => {
        if (!exitKey) {
          const eff = index.parserKey(key, s.options);
          if (!effectIsExit(eff)) {
            return flatMap2(exit2(eff), (exit) => parseIndex(s, key, index, exit));
          }
          exitKey = eff;
        }
        if (exitKey._tag === "Failure") {
          return wrapPropertyKeyIssue(s, ast, key, exitKey) ?? void_2;
        }
        const k2 = exitKey === sameExit ? key : exitKey[args];
        const inputValue = s.input[key];
        const result = index.parserValue(inputValue, s.options);
        return effectIsExit(result) ? finishIndex(s, key, k2, inputValue, result) : flatMap2(exit2(result), (exit) => finishIndex(s, key, k2, inputValue, exit));
      };
      const parseStringIndex = (s, key, index) => {
        const inputValue = s.input[key];
        const result = index.parserValue(inputValue, s.options);
        return effectIsExit(result) ? finishIndex(s, key, key, inputValue, result) : flatMap2(exit2(result), (exit) => finishIndex(s, key, key, inputValue, exit));
      };
      const parseIndexes = indexCount ? iterateConcurrent()({
        onItem: (s, [key, index]) => index.is.parameter === string2 ? parseStringIndex(s, key, index) : parseIndex(s, key, index),
        step: (_s, _item, exit) => exit._tag === "Failure" ? exit : undefined
      }) : undefined;
      return fnUntracedEager2(function* (input, options) {
        if (input === missing) {
          return missing;
        }
        if (!(typeof input === "object" && input !== null && !Array.isArray(input))) {
          return yield* fail5(new InvalidType(ast, input, options));
        }
        compileMembers();
        const record = input;
        const out = {};
        const state = {
          ast,
          input: record,
          out,
          issues: undefined,
          options
        };
        const errorsAllOption = options.errors === "all";
        const onExcessPropertyError = options.onExcessProperty === "error";
        const concurrency = options.concurrency === undefined ? 1 : resolveConcurrency(options.concurrency);
        const indexKeys = indexCount && onExcessPropertyError ? ast.indexSignatures.map((index) => getIndexSignatureKeys(record, index.parameter, options)) : undefined;
        if (onExcessPropertyError) {
          const coveredKeys = indexKeys ? new Set(expectedKeys) : expectedKeys;
          if (indexKeys) {
            for (const keys of indexKeys) {
              for (const key of keys)
                coveredKeys.add(key);
            }
          }
          const inputKeys = Reflect.ownKeys(record);
          for (let i = 0;i < inputKeys.length; i++) {
            const key = inputKeys[i];
            if (!coveredKeys.has(key) && Object.prototype.propertyIsEnumerable.call(record, key)) {
              const unexpected = new UnexpectedKey(ast, record[key], options);
              const issue = new Pointer([key], unexpected);
              if (errorsAllOption) {
                if (state.issues) {
                  state.issues.push(issue);
                } else {
                  state.issues = [issue];
                }
                continue;
              } else {
                return yield* fail5(new Composite(ast, [issue], input, options));
              }
            }
          }
        }
        if (hasProperties) {
          const eff = concurrency === 1 ? parseProperties(state, properties) : parsePropertiesConcurrent(state, properties, {
            concurrency
          });
          if (eff)
            yield* eff;
        }
        if (indexCount && concurrency === 1) {
          for (let i = 0;i < indexCount; i++) {
            const index = indexes[i];
            const parse = index.is.parameter === string2 ? parseStringIndex : parseIndex;
            const keys = indexKeys?.[i] ?? (index.is.parameter === string2 ? Object.keys(record) : getIndexSignatureKeys(record, index.is.parameter, options));
            for (let j = 0;j < keys.length; j++) {
              const eff = parse(state, keys[j], index);
              if (!effectIsExit(eff))
                yield* eff;
              else if (eff._tag === "Failure")
                return yield* eff;
            }
          }
        } else if (parseIndexes) {
          const keyPairs = empty2();
          for (let i = 0;i < indexCount; i++) {
            const index = indexes[i];
            const keys = indexKeys?.[i] ?? (index.is.parameter === string2 ? Object.keys(record) : getIndexSignatureKeys(record, index.is.parameter, options));
            for (let j = 0;j < keys.length; j++) {
              keyPairs.push([keys[j], index]);
            }
          }
          const eff = parseIndexes(state, keyPairs, {
            concurrency
          });
          if (eff)
            yield* eff;
        }
        if (state.issues) {
          return yield* fail5(new Composite(ast, state.issues, input, options));
        }
        return out;
      });
    };
    if (indexCount)
      return makeFallback();
    let fallback;
    const resume = (snapshot, index, pending) => {
      const property = properties[index];
      return flatMap2(exit2(pending), (exit) => {
        const state = {
          ...snapshot,
          out: {
            ...snapshot.out
          }
        };
        const terminal = stepProperty(state, property, exit);
        if (terminal)
          return terminal;
        const done = () => succeed6(state.out);
        const eff = parseProperties(state, properties.slice(index + 1));
        return eff ? flatMapEager2(eff, done) : done();
      });
    };
    return (input, options) => {
      if (input === missing)
        return missingExit;
      if (options.errors === "all" || options.onExcessProperty !== undefined || options.concurrency !== undefined && resolveConcurrency(options.concurrency) !== 1) {
        return (fallback ??= makeFallback())(input, options);
      }
      if (!(typeof input === "object" && input !== null && !Array.isArray(input))) {
        return fail5(new InvalidType(ast, input, options));
      }
      const props = compileMembers();
      const record = input;
      const out = {};
      const state = {
        ast,
        input: record,
        out,
        issues: undefined,
        options
      };
      try {
        for (let index = 0;index < props.length; index++) {
          const property = props[index];
          const name = property.name;
          const hasKey = hasPropertySignature(record, name);
          const value = hasKey ? record[name] : missing;
          const exit = property.parser(value, options);
          if (!effectIsExit(exit)) {
            return resume(state, index, exit);
          }
          if (exit === sameExit) {
            if (hasKey)
              assignProperty(out, name, value);
            continue;
          }
          const terminal = stepProperty(state, property, exit);
          if (terminal)
            return terminal;
        }
      } catch (error) {
        return die3(error);
      }
      return succeed6(out);
    };
  }
  _rebuild(recur, recurParameter, checks, encodingChecks) {
    const props = mapOrSame(this.propertySignatures, (ps) => {
      const t = recur(ps.type);
      return t === ps.type ? ps : new PropertySignature(ps.name, t);
    });
    const indexes = mapOrSame(this.indexSignatures, (is) => {
      const p = recurParameter(is.parameter);
      const t = recur(is.type);
      return p === is.parameter && t === is.type ? is : new IndexSignature(p, t);
    });
    return props === this.propertySignatures && indexes === this.indexSignatures && checks === this.checks && encodingChecks === this.encodingChecks ? this : new Objects(props, indexes, this.annotations, checks, undefined, this.context, encodingChecks);
  }
  flip(recur) {
    return this._rebuild(recur, recur, this.encodingChecks, this.checks);
  }
  recur(recur, recurParameter = recur) {
    return this._rebuild(recur, recurParameter, this.checks, this.encodingChecks);
  }
  getExpected() {
    if (this.propertySignatures.length === 0 && this.indexSignatures.length === 0)
      return "object | array";
    return "object";
  }
};
function stepProperty(s, p, exit) {
  if (exit._tag === "Failure") {
    return wrapPropertyKeyIssue(s, s.ast, p.name, exit);
  }
  if (exit === sameExit)
    return;
  const value = exit[args];
  if (value !== missing) {
    assignProperty(s.out, p.name, value);
    return;
  }
  delete s.out[p.name];
  if (!isOptional(p.type)) {
    const issue = new Pointer([p.name], new MissingKey(p.type.context?.annotations));
    if (s.options.errors === "all") {
      if (s.issues)
        s.issues.push(issue);
      else
        s.issues = [issue];
      return;
    } else {
      return fail4(new Composite(s.ast, [issue], s.input, s.options));
    }
  }
}
var parsePropertiesOptions = {
  onItem(s, p) {
    if (!hasPropertySignature(s.input, p.name)) {
      return p.parser(missing, s.options);
    }
    const value = s.input[p.name];
    assignProperty(s.out, p.name, value);
    return p.parser(value, s.options);
  },
  step: stepProperty
};
var parseProperties = /* @__PURE__ */ iterateEager()(parsePropertiesOptions);
var parsePropertiesConcurrent = /* @__PURE__ */ iterateConcurrent()(parsePropertiesOptions);
function combineChecks(a, b) {
  if (!a)
    return b;
  if (!b)
    return a;
  return [...a, ...b];
}
function struct(fields, checks, annotations) {
  return new Objects(Reflect.ownKeys(fields).map((key) => {
    return new PropertySignature(key, fields[key].ast);
  }), [], annotations, checks);
}
function getAST(self) {
  return self.ast;
}
function union(members, options, checks) {
  return new Union(members.map(getAST), options, undefined, checks);
}
function structWithRest(ast, records) {
  if (ast.encoding || records.some((r) => r.encoding)) {
    throw new Error("StructWithRest does not support encodings");
  }
  let propertySignatures = ast.propertySignatures;
  let indexSignatures = ast.indexSignatures;
  let checks = ast.checks;
  for (const record of records) {
    for (const propertySignature of record.propertySignatures) {
      if (propertySignatures.some((ps) => ps.name === propertySignature.name)) {
        throw new Error(`Duplicate identifier: ${JSON.stringify(propertySignature.name)}. ts(2300)`);
      }
    }
    propertySignatures = propertySignatures.concat(record.propertySignatures);
    indexSignatures = indexSignatures.concat(record.indexSignatures);
    checks = combineChecks(checks, record.checks);
  }
  return new Objects(propertySignatures, indexSignatures, undefined, checks);
}
var toCandidate = /* @__PURE__ */ memoizeIdempotent((ast) => {
  while (true) {
    if (isSuspend(ast))
      return unknown;
    const encoding = ast.encoding;
    if (!encoding) {
      return ast.recur?.(toCandidate, identity) ?? ast;
    }
    if (encoding.some((link) => link.transformation._tag === "Middleware" && link.transformation.decode !== identity))
      return unknown;
    ast = encoding[encoding.length - 1].to;
  }
});
function getCandidateTypes(ast) {
  switch (ast._tag) {
    case "Null":
      return ["null"];
    case "Undefined":
      return ["undefined"];
    case "String":
    case "TemplateLiteral":
      return ["string"];
    case "Number":
      return ["number"];
    case "Boolean":
      return ["boolean"];
    case "Symbol":
    case "UniqueSymbol":
      return ["symbol"];
    case "BigInt":
      return ["bigint"];
    case "Arrays":
      return ["array"];
    case "ObjectKeyword":
      return ["object", "array", "function"];
    case "Objects":
      return ast.propertySignatures.length || ast.indexSignatures.length ? ["object"] : ["string", "number", "boolean", "symbol", "bigint", "object", "array", "function"];
    case "Enum":
      return Array.from(new Set(ast.enums.map(([, v]) => typeof v)));
    case "Literal":
      return [typeof ast.literal];
    case "Union":
      return Array.from(new Set(ast.types.flatMap(getCandidateTypes)));
    default:
      return ["null", "undefined", "string", "number", "boolean", "symbol", "bigint", "object", "array", "function"];
  }
}
function collectSentinels(ast) {
  switch (ast._tag) {
    default:
      return [];
    case "Declaration": {
      const s = ast.annotations?.[SENTINELS_ANNOTATION_KEY];
      return Array.isArray(s) ? s : [];
    }
    case "Objects":
      return ast.propertySignatures.flatMap((ps) => {
        const type = ps.type;
        if (!isOptional(type)) {
          if (isLiteral(type)) {
            return [{
              key: ps.name,
              literal: type.literal
            }];
          }
          if (isUniqueSymbol(type)) {
            return [{
              key: ps.name,
              literal: type.symbol
            }];
          }
        }
        return [];
      });
    case "Arrays":
      return ast.elements.flatMap((e, i) => {
        if (!isOptional(e)) {
          if (isLiteral(e)) {
            return [{
              key: i,
              literal: e.literal
            }];
          }
          if (isUniqueSymbol(e)) {
            return [{
              key: i,
              literal: e.symbol
            }];
          }
        }
        return [];
      });
    case "Union": {
      if (ast.types.length === 0)
        return [];
      const members = ast.types.map((type) => collectSentinels(toCandidate(type)));
      return members[0].filter((s) => members.every((sentinels) => sentinels.some((o) => o.key === s.key && o.literal === s.literal)));
    }
    case "Suspend":
      return collectSentinels(ast.thunk());
  }
}
var candidateIndexCache = /* @__PURE__ */ new WeakMap;
var emptyCandidates = /* @__PURE__ */ Object.freeze([]);
var getRuntimeType = (input) => input === null ? "null" : Array.isArray(input) ? "array" : typeof input;
var hasPropertySignature = (input, key) => key === "__proto__" ? Object.hasOwn(input, key) : (key in input);
function getCandidateIndex(types) {
  let index = candidateIndexCache.get(types);
  if (index)
    return index;
  let bySentinel;
  let sentinelCandidateCount = 0;
  let otherwise;
  let literalCandidates;
  let onlyLiterals = true;
  const literalOf = [];
  for (let i = 0;i < types.length; i++) {
    const a = types[i];
    const encoded = toCandidate(a);
    if (isNever2(encoded))
      continue;
    if (isLiteral(encoded) || isUniqueSymbol(encoded)) {
      literalCandidates ??= new Map;
      const literal = isLiteral(encoded) ? encoded.literal : encoded.symbol;
      literalOf[i] = literal;
      let arr = literalCandidates.get(literal);
      if (!arr)
        literalCandidates.set(literal, arr = []);
      arr.push(i);
    } else {
      onlyLiterals = false;
    }
    const sentinels = collectSentinels(encoded);
    if (sentinels.length) {
      bySentinel ??= new Map;
      sentinelCandidateCount++;
      for (const {
        key,
        literal
      } of sentinels) {
        let entry = bySentinel.get(key);
        if (!entry)
          bySentinel.set(key, entry = [new Map, new Set]);
        entry[1].add(i);
        let indexes = entry[0].get(literal);
        if (!indexes)
          entry[0].set(literal, indexes = new Set);
        indexes.add(i);
      }
    } else {
      otherwise ??= {};
      const candidateTypes = getCandidateTypes(encoded);
      for (const t of candidateTypes)
        (otherwise[t] ??= []).push(i);
    }
  }
  const fallbacks = {};
  const getFallback = (type) => fallbacks[type] ??= Object.freeze(otherwise?.[type] ?? emptyCandidates);
  if (onlyLiterals && literalCandidates) {
    literalCandidates.forEach(Object.freeze);
    index = (input) => literalCandidates.get(input) ?? emptyCandidates;
  } else if (bySentinel?.size === 1 && !otherwise) {
    const [key, [byValue]] = bySentinel.entries().next().value;
    const candidates = new Map;
    for (const [literal, indexes] of byValue) {
      candidates.set(literal, Object.freeze(Array.from(indexes)));
    }
    const all = Object.freeze(types.map((_, i) => i));
    index = (input, isConstructor) => {
      if (isObjectKeyword(input)) {
        const value = hasPropertySignature(input, key) ? input[key] : undefined;
        if (value !== undefined)
          return candidates.get(value) ?? emptyCandidates;
        if (isConstructor)
          return all;
      }
      return emptyCandidates;
    };
  } else if (bySentinel) {
    let commonSentinel;
    for (const entry of bySentinel) {
      if ((!commonSentinel || entry[1][0].size > commonSentinel[1][0].size) && entry[1][1].size === sentinelCandidateCount) {
        commonSentinel = entry;
      }
    }
    index = (input, isConstructor) => {
      const runtimeType = getRuntimeType(input);
      if (!isObjectKeyword(input))
        return getFallback(runtimeType);
      const selected = new Set(otherwise?.[runtimeType]);
      let directKey;
      if (commonSentinel) {
        const [key, [byValue]] = commonSentinel;
        const hasKey = hasPropertySignature(input, key);
        const value = hasKey ? input[key] : undefined;
        if (hasKey && (!isConstructor || value !== undefined)) {
          const match = byValue.get(value);
          if (!match)
            return getFallback(runtimeType);
          for (const i of match)
            selected.add(i);
          directKey = key;
        }
      }
      if (directKey === undefined) {
        for (const [key, [byValue, all]] of bySentinel) {
          const hasKey = hasPropertySignature(input, key);
          const value = hasKey ? input[key] : undefined;
          if (hasKey && (!isConstructor || value !== undefined)) {
            const match = byValue.get(value);
            if (match) {
              for (const i of match)
                selected.add(i);
            }
          } else if (isConstructor) {
            for (const i of all)
              selected.add(i);
          }
        }
      }
      for (const [key, [byValue, all]] of bySentinel) {
        if (key === directKey)
          continue;
        const hasKey = hasPropertySignature(input, key);
        const value = hasKey ? input[key] : undefined;
        if (hasKey && (!isConstructor || value !== undefined)) {
          const match = byValue.get(value);
          for (const i of selected) {
            if (all.has(i) && !match?.has(i))
              selected.delete(i);
          }
        }
      }
      return Array.from(selected).sort((a, b) => a - b);
    };
  } else {
    index = (input) => {
      const fallback = getFallback(getRuntimeType(input));
      return literalCandidates ? fallback.filter((i) => literalOf[i] === undefined || literalOf[i] === input) : fallback;
    };
  }
  candidateIndexCache.set(types, index);
  return index;
}
var Union = class extends ASTNodeImpl {
  _tag = "Union";
  types;
  options;
  encodingChecks;
  constructor(types, options, annotations, checks, encoding, context, encodingChecks) {
    super(annotations, checks, encoding, context);
    this.types = types;
    this.options = options;
    this.encodingChecks = encodingChecks;
  }
  getParser(compile, compileField) {
    const ast = this;
    const isConstructor = compileField !== undefined;
    const parsers = [];
    const parser = (i) => parsers[i] ??= compile(ast.types[i]);
    let index;
    return (input, options) => {
      if (input === missing) {
        return missingExit;
      }
      const candidates = (index ??= getCandidateIndex(ast.types))(input, isConstructor);
      if (candidates.length === 0) {
        return fail5(new AnyOf(ast, [], input, options));
      }
      if (candidates.length === 1) {
        const result = parser(candidates[0])(input, options);
        if (result._tag === "Success")
          return result;
        return effectIsExit(result) ? failSingleUnionCandidate(ast, result.cause, input, options) : catchSingleUnionCandidate(ast, result, input, options);
      }
      return parseUnionCandidates(ast, parser, candidates, input, options);
    };
  }
  _rebuild(recur, checks, encodingChecks) {
    const types = mapOrSame(this.types, recur);
    return types === this.types && checks === this.checks && encodingChecks === this.encodingChecks ? this : new Union(types, this.options, this.annotations, checks, undefined, this.context, encodingChecks);
  }
  recur(recur) {
    return this._rebuild(recur, this.checks, this.encodingChecks);
  }
  flip(recur) {
    return this._rebuild(recur, this.encodingChecks, this.checks);
  }
  matchPart(s, options) {
    for (const type of this.types) {
      const out = type.matchPart(s, options);
      if (out !== undefined)
        return out;
    }
    return;
  }
  getExpected(getExpected) {
    const expected = this.annotations?.expected;
    if (typeof expected === "string")
      return expected;
    if (this.types.length === 0)
      return "never";
    const types = this.types.map((type) => {
      const encoded = toEncoded(type);
      switch (encoded._tag) {
        case "Arrays": {
          const literals = encoded.elements.filter(isLiteral);
          if (literals.length > 0) {
            return `${formatIsMutable(encoded.isMutable)}[ ${literals.map((e) => getExpected(e) + formatIsOptional(e.context?.isOptional)).join(", ")}, ... ]`;
          }
          break;
        }
        case "Objects": {
          const literals = encoded.propertySignatures.filter((ps) => isLiteral(ps.type));
          if (literals.length > 0) {
            return `{ ${literals.map((ps) => `${formatIsMutable(ps.type.context?.isMutable)}${formatPropertyKey(ps.name)}${formatIsOptional(ps.type.context?.isOptional)}: ${getExpected(ps.type)}`).join(", ")}, ... }`;
          }
          break;
        }
      }
      return getExpected(encoded);
    });
    return Array.from(new Set(types)).join(" | ");
  }
};
function failSingleUnionCandidate(ast, cause, input, options) {
  const issue = getSchemaIssue(cause);
  if (!issue)
    return failCause2(cause);
  return fail4(new AnyOf(ast, [issue], input, options));
}
function catchSingleUnionCandidate(ast, result, input, options) {
  return catchCause2(result, (cause) => failSingleUnionCandidate(ast, cause, input, options));
}
function parseUnionCandidates(ast, parser, candidates, input, options) {
  const state = {
    ast,
    parser,
    input,
    out: undefined,
    successes: ast.options?.mode === "oneOf" ? [] : undefined,
    issues: undefined,
    options
  };
  const eff = parseUnion(state, candidates);
  if (!eff) {
    if (state.out)
      return state.out;
    return fail5(new AnyOf(ast, state.issues ?? [], input, options));
  }
  if (effectIsExit(eff))
    return resumeUnion(eff, state);
  let first = true;
  return suspend2(() => {
    if (!first)
      return parseUnionCandidates(ast, parser, candidates, input, options);
    first = false;
    return resumeUnion(eff, state);
  });
}
function resumeUnion(eff, state) {
  return flatMapEager2(eff, (_) => {
    if (state.out === sameExit)
      return succeed5(state.input);
    if (state.out)
      return state.out;
    return fail5(new AnyOf(state.ast, state.issues ?? [], state.input, state.options));
  });
}
var parseUnion = /* @__PURE__ */ iterateEager()({
  onItem(s, i) {
    return s.parser(i)(s.input, s.options);
  },
  step(s, i, exit) {
    if (exit._tag === "Failure") {
      const issue = getSchemaIssue(exit.cause);
      if (issue === undefined) {
        return exit;
      }
      if (s.issues)
        s.issues.push(issue);
      else
        s.issues = [issue];
    } else {
      if (s.out && s.successes) {
        s.successes.push(s.ast.types[i]);
        return fail4(new OneOf(s.ast, s.successes, s.input, s.options));
      }
      s.out = exit;
      if (s.successes) {
        s.successes.push(s.ast.types[i]);
      } else {
        return void_2;
      }
    }
  }
});
var nonFiniteLiterals = /* @__PURE__ */ new Union([/* @__PURE__ */ new Literal("Infinity"), /* @__PURE__ */ new Literal("-Infinity"), /* @__PURE__ */ new Literal("NaN")]);
function formatIsMutable(isMutable) {
  return isMutable ? "" : "readonly ";
}
function formatIsOptional(isOptional) {
  return isOptional ? "?" : "";
}
var Suspend = class extends ASTNodeImpl {
  _tag = "Suspend";
  thunk;
  constructor(thunk, annotations, checks, encoding, context) {
    if (checks) {
      throw new Error("Cannot add checks to Suspend");
    }
    super(annotations, undefined, encoding, context);
    let ast;
    this.thunk = () => ast ??= thunk();
  }
  getParser(compile) {
    let parser;
    return (input, options) => (parser ??= compile(this.thunk()))(input, options);
  }
  recur(recur) {
    return new Suspend(() => recur(this.thunk()), this.annotations, undefined, undefined, this.context);
  }
  getExpected(getExpected) {
    return getExpected(this.thunk());
  }
};
var Filter2 = class extends Class {
  _tag = "Filter";
  run;
  annotations;
  aborted;
  constructor(run, annotations = undefined, aborted = false) {
    super();
    this.run = run;
    this.annotations = annotations;
    this.aborted = aborted;
  }
  annotate(annotations) {
    return new Filter2(this.run, {
      ...this.annotations,
      ...annotations
    }, this.aborted);
  }
  abort() {
    return new Filter2(this.run, this.annotations, true);
  }
  and(other, annotations) {
    return new FilterGroup([this, other], annotations);
  }
};
var FilterGroup = class extends Class {
  _tag = "FilterGroup";
  checks;
  annotations;
  constructor(checks, annotations = undefined) {
    super();
    this.checks = checks;
    this.annotations = annotations;
  }
  annotate(annotations) {
    return new FilterGroup(this.checks, {
      ...this.annotations,
      ...annotations
    });
  }
  and(other, annotations) {
    return new FilterGroup([this, other], annotations);
  }
};
function makeFilter(filter, annotations, aborted = false) {
  return new Filter2((input, ast, options) => normalizeFilterOutput(ast, filter(input, ast, options), input, options), annotations, aborted);
}
function isFinite(annotations) {
  return makeFilter((n) => globalThis.Number.isFinite(n), {
    expected: "a finite number",
    representation: {
      id: "effect/schema/isFinite",
      payload: null
    },
    toJsonSchema: () => ({
      type: "number"
    }),
    toCode: () => ({
      runtime: "Schema.isFinite()"
    }),
    arbitraryConstraint: {
      number: "finite"
    },
    ...annotations
  });
}
var finite = /* @__PURE__ */ appendChecks(number2, [/* @__PURE__ */ isFinite()]);
var numberToJson = /* @__PURE__ */ new Link(/* @__PURE__ */ new Union([finite, nonFiniteLiterals]), /* @__PURE__ */ new Transformation(/* @__PURE__ */ Number3(), /* @__PURE__ */ transform((n) => globalThis.Number.isFinite(n) ? n : globalThis.String(n))));
function isPattern(regExp, annotations) {
  const copy = new globalThis.RegExp(regExp);
  const payload = {
    source: copy.source,
    flags: copy.flags
  };
  return makeFilter((s) => {
    copy.lastIndex = 0;
    return copy.test(s);
  }, {
    expected: `a string matching the RegExp ${payload.source}`,
    representation: {
      id: "effect/schema/isPattern",
      payload
    },
    toJsonSchema: () => [{}, true],
    arbitraryConstraint: {
      patterns: [payload]
    },
    ...annotations
  });
}
var bodyOwners = /* @__PURE__ */ new WeakMap;
function copy(ast, changes) {
  const out = Object.assign(Object.create(Object.getPrototypeOf(ast)), ast, changes);
  if (Reflect.ownKeys(changes).every((key) => key === "context" || key === "encoding")) {
    bodyOwners.set(out, getContextOwner(ast));
  }
  return out;
}
function getContextOwner(ast) {
  const existing = bodyOwners.get(ast);
  if (existing !== undefined)
    return existing;
  if (ast.encoding === undefined)
    return ast;
  const owner = Object.assign(Object.create(Object.getPrototypeOf(ast)), ast, {
    encoding: undefined
  });
  bodyOwners.set(ast, owner);
  return owner;
}
function replaceEncoding(ast, encoding) {
  return ast.encoding === encoding ? ast : copy(ast, {
    encoding
  });
}
function replaceContext(ast, context) {
  if (ast.context === context) {
    return ast;
  }
  const owner = getContextOwner(ast);
  if (owner.context === context && owner.encoding === ast.encoding) {
    return owner;
  }
  return copy(ast, {
    context
  });
}
function getLastEncoding(ast) {
  return ast.encoding ? getLastEncoding(ast.encoding[ast.encoding.length - 1].to) : ast;
}
function annotate(ast, annotations) {
  if (ast.checks) {
    const last = ast.checks[ast.checks.length - 1];
    return replaceChecks(ast, append(ast.checks.slice(0, -1), last.annotate(annotations)));
  }
  return copy(ast, {
    annotations: {
      ...ast.annotations,
      ...annotations
    }
  });
}
function replaceChecks(ast, checks) {
  if (ast._tag === "Suspend" && checks) {
    throw new Error("Cannot add checks to Suspend");
  }
  if (ast.checks === checks) {
    return ast;
  }
  return copy(ast, {
    checks
  });
}
function appendChecks(ast, checks) {
  return replaceChecks(ast, combineChecks(ast.checks, checks));
}
function mapLink(link, f) {
  const to = f(link.to);
  return to === link.to ? link : new Link(to, link.transformation);
}
function updateLastLink(encoding, f) {
  const links = encoding;
  const last = links[links.length - 1];
  const out = mapLink(last, f);
  return out === last ? encoding : append(encoding.slice(0, encoding.length - 1), out);
}
function applyToLastLink(f) {
  return (ast) => ast.encoding ? replaceEncoding(ast, updateLastLink(ast.encoding, f)) : ast;
}
function applyToSelfOrLastLinkEncodingIdempotent(f, options) {
  function out(ast) {
    if (ast.encoding) {
      const last = ast.encoding[ast.encoding.length - 1];
      return options?.stopAt?.(last) ? ast : replaceEncoding(ast, updateLastLink(ast.encoding, out));
    }
    return f(ast);
  }
  return memoizeIdempotent(out);
}
function appendTransformation(from, transformation, to) {
  const link = new Link(from, transformation);
  return replaceEncoding(to, to.encoding ? [...to.encoding, link] : [link]);
}
function mapOrSame(as, f) {
  let out;
  for (let i = 0;i < as.length; i++) {
    const a = as[i];
    const fa = f(a);
    if (out) {
      out[i] = fa;
    } else if (fa !== a) {
      out = new Array(as.length);
      for (let j = 0;j < i; j++) {
        out[j] = as[j];
      }
      out[i] = fa;
    }
  }
  return out ?? as;
}
function annotateKey(ast, annotations) {
  const context = ast.context ? new Context(ast.context.isOptional, ast.context.isMutable, ast.context.constructorDefault, {
    ...ast.context.annotations,
    ...annotations
  }) : new Context(false, false, undefined, annotations);
  return replaceContext(ast, context);
}
var optionalKey = /* @__PURE__ */ memoizeIdempotent((ast) => {
  const context = ast.context ? ast.context.isOptional === false ? new Context(true, ast.context.isMutable, ast.context.constructorDefault, ast.context.annotations) : ast.context : new Context(true, false);
  return optionalKeyLastLink(replaceContext(ast, context));
});
var optionalKeyLastLink = /* @__PURE__ */ applyToLastLink(optionalKey);
var optional = /* @__PURE__ */ memoize((ast) => optionalKey(new Union([ast, undefined_2])));
function withConstructorDefault(ast, defaultValue) {
  const context = ast.context ? new Context(ast.context.isOptional, ast.context.isMutable, defaultValue, ast.context.annotations) : new Context(false, false, defaultValue);
  return replaceContext(ast, context);
}
function decodeTo(from, to, transformation) {
  return appendTransformation(from, transformation, to);
}
function parseParameter(ast) {
  const literals = [];
  const parameters = [];
  function addLiteral(literal) {
    if (!literals.includes(literal)) {
      literals.push(literal);
    }
  }
  function go(ast) {
    switch (ast._tag) {
      case "Literal":
        if (isPropertyKey(ast.literal)) {
          addLiteral(ast.literal);
        }
        return;
      case "UniqueSymbol":
        addLiteral(ast.symbol);
        return;
      case "Enum":
        for (const [, value] of ast.enums) {
          addLiteral(value);
        }
        return;
      case "Never":
        return;
      case "Union":
        for (let i = 0;i < ast.types.length; i++) {
          go(ast.types[i]);
        }
        return;
      default:
        parameters.push(ast);
    }
  }
  go(ast);
  return {
    literals,
    parameters
  };
}
function record(key, value) {
  const {
    literals,
    parameters: indexSignatures
  } = parseParameter(key);
  return new Objects(literals.map((literal) => new PropertySignature(literal, value)), indexSignatures.map((parameter) => new IndexSignature(parameter, value)));
}
function isOptional(ast) {
  return ast.context?.isOptional ?? false;
}
function isStructuralCheck(check) {
  return check.annotations?.[STRUCTURAL_ANNOTATION_KEY] === true || check._tag === "FilterGroup" && check.checks.every(isStructuralCheck);
}
function extractStructuralChecks(checks) {
  function extract(check) {
    if (isStructuralCheck(check))
      return [check];
    return check._tag === "FilterGroup" ? check.checks.flatMap(extract) : [];
  }
  const out = checks.flatMap(extract);
  return isArrayNonEmpty2(out) ? out : undefined;
}
function canPreserveEncodingChecks(ast) {
  let preserve = true;
  function visit(child) {
    preserve = preserve && !child.encoding && !isSuspend(child);
    if (preserve && "recur" in child)
      child.recur(visit);
    return child;
  }
  if ("recur" in ast)
    ast.recur(visit);
  return preserve;
}
var toType = /* @__PURE__ */ memoizeIdempotent((ast) => {
  const owner = getContextOwner(ast);
  if (owner !== ast) {
    const type = toType(owner);
    return type === owner && ast.encoding === undefined ? ast : replaceContext(type, ast.context);
  }
  const type = "recur" in ast ? ast.recur(toType) : ast;
  if ("encodingChecks" in type && type.encodingChecks) {
    const checks = canPreserveEncodingChecks(ast) ? type.encodingChecks : isArrays(type) || isObjects(type) || isDeclaration(type) && type.typeParameters.length > 0 ? extractStructuralChecks(type.encodingChecks) : undefined;
    return copy(type, {
      encodingChecks: undefined,
      checks: combineChecks(type.checks, checks)
    });
  }
  return type;
});
var toEncoded = /* @__PURE__ */ memoizeIdempotent((ast) => {
  return toType(flip2(ast));
});
function flipEncoding(ast, encoding) {
  const links = encoding;
  const len = links.length;
  const last = links[len - 1];
  const ls = [new Link(flip2(replaceEncoding(ast, undefined)), links[0].transformation.flip())];
  for (let i = 1;i < len; i++) {
    ls.unshift(new Link(flip2(links[i - 1].to), links[i].transformation.flip()));
  }
  const to = flip2(last.to);
  if (to.encoding) {
    return replaceEncoding(to, [...to.encoding, ...ls]);
  } else {
    return replaceEncoding(to, ls);
  }
}
var flip2 = /* @__PURE__ */ memoize((ast) => {
  if (ast.encoding) {
    return flipEncoding(ast, ast.encoding);
  }
  const owner = getContextOwner(ast);
  if (owner !== ast) {
    const flipped = flip2(owner);
    return flipped === owner ? ast : replaceContext(flipped, ast.context);
  }
  return "flip" in ast ? ast.flip(flip2) : ("recur" in ast) ? ast.recur(flip2) : ast;
});
function fromConst(ast, value) {
  const succeed = value === 0 ? sameExit : succeed6(value);
  return (input, options) => {
    if (input === missing)
      return missingExit;
    if (input === value)
      return succeed;
    return fail5(new InvalidType(ast, input, options));
  };
}
function fromRefinement(ast, refinement) {
  return (input, options) => {
    if (input === missing)
      return missingExit;
    if (refinement(input))
      return sameExit;
    return fail5(new InvalidType(ast, input, options));
  };
}
function segmentTemplateLiteralParts(ast, input, options) {
  const parts = ast.encodedParts;
  const literals = ast.literals;
  const inputLength = input.length;
  for (let i = 0;i < literals.length; i++) {
    const literal = literals[i];
    if (literal && !input.includes(literal))
      return;
  }
  if (ast.suffixLengths[0] > inputLength)
    return;
  const out = new Array(parts.length);
  let failures;
  function go(i, pos) {
    if (i === parts.length)
      return pos === inputLength;
    if (failures?.has(i * (inputLength + 1) + pos))
      return false;
    const part = parts[i];
    if (i === parts.length - 1) {
      const s = input.slice(pos);
      if (part.matchPart(s, options) !== undefined) {
        out[i] = s;
        return true;
      }
    } else if (part._tag === "Literal") {
      const s = literals[i];
      if (input.startsWith(s, pos) && go(i + 1, pos + s.length)) {
        out[i] = s;
        return true;
      }
    } else {
      const maximumEnd = inputLength - ast.suffixLengths[i + 1];
      const anchor = literals[i + 1];
      let end = anchor === undefined ? maximumEnd : input.lastIndexOf(anchor, maximumEnd);
      while (end >= pos) {
        const s = input.slice(pos, end);
        if (part.matchPart(s, options) !== undefined && go(i + 1, end)) {
          out[i] = s;
          return true;
        }
        if (end === 0)
          break;
        end = anchor === undefined ? end - 1 : input.lastIndexOf(anchor, end - 1);
      }
    }
    failures ??= new Set;
    failures.add(i * (inputLength + 1) + pos);
    return false;
  }
  return go(0, 0) ? out : undefined;
}
var parameterFromPropertyKey = /* @__PURE__ */ applyToSelfOrLastLinkEncodingIdempotent((ast) => {
  switch (ast._tag) {
    default:
      return ast;
    case "Number":
      return ast.toCodecStringTree();
    case "Union":
      return ast.recur(parameterFromPropertyKey);
  }
});
var partFromString = /* @__PURE__ */ applyToSelfOrLastLinkEncodingIdempotent((ast) => {
  switch (ast._tag) {
    default:
      return ast;
    case "Number":
    case "Literal":
    case "BigInt":
      return ast.toCodecStringTree();
    case "Union":
      return ast.recur(partFromString);
  }
});
var isStringFiniteRegExp = /* @__PURE__ */ new globalThis.RegExp(`^${FINITE_PATTERN}$`);
var isStringNumberRegExp = /* @__PURE__ */ new globalThis.RegExp(`^(?:${FINITE_PATTERN}|Infinity|-Infinity|NaN)$`);
function isStringFinite(annotations) {
  return isPattern(isStringFiniteRegExp, {
    expected: "a string representing a finite number",
    representation: {
      id: "effect/schema/isStringFinite",
      payload: null
    },
    toJsonSchema: () => ({
      pattern: isStringFiniteRegExp.source
    }),
    ...annotations
  });
}
var finiteString = /* @__PURE__ */ appendChecks(string2, [/* @__PURE__ */ isStringFinite()]);
var finiteToString = /* @__PURE__ */ new Link(finiteString, numberFromString);
var numberToString = /* @__PURE__ */ new Link(/* @__PURE__ */ new Union([finiteString, nonFiniteLiterals]), numberFromString);
var BIGINT_PATTERN = "-?\\d+";
var isStringBigIntRegExp = /* @__PURE__ */ new globalThis.RegExp(`^${BIGINT_PATTERN}$`);
var REGEXP_PATTERN = "Symbol\\(([\\s\\S]*)\\)";
var isStringSymbolRegExp = /* @__PURE__ */ new globalThis.RegExp(`^${REGEXP_PATTERN}$`);
function collectIssues(checks, value, issues, ast, options) {
  for (let i = 0;i < checks.length; i++) {
    const check = checks[i];
    if (check._tag === "FilterGroup") {
      issues = collectIssues(check.checks, value, issues, ast, options);
      if (issues && (options.errors !== "all" || issues[issues.length - 1].filter.aborted)) {
        return issues;
      }
    } else {
      const issue = check.run(value, ast, options);
      if (issue) {
        const filter = new Filter(check, issue, value, options);
        if (issues)
          issues.push(filter);
        else
          issues = [filter];
        if (options.errors !== "all" || check.aborted) {
          return issues;
        }
      }
    }
  }
  return issues;
}
function getConstructorDescriptor(ast) {
  if (!isDeclaration(ast))
    return;
  const getDescriptor = ast.annotations?.[CONSTRUCTOR_ANNOTATION_KEY];
  return isFunction(getDescriptor) ? getDescriptor(ast.typeParameters) : undefined;
}
function isJsonLeaf(u) {
  return u === null || typeof u === "string" || typeof u === "boolean" || typeof u === "number" && globalThis.Number.isFinite(u);
}
function isStringTreeLeaf(u) {
  return u === undefined || typeof u === "string";
}
function isTree(u, isLeaf) {
  const cache = new WeakMap;
  const stack = [];
  outer:
    while (true) {
      if (typeof u !== "object" || u === null) {
        if (!isLeaf(u)) {
          return false;
        }
      } else {
        const value = u;
        const cached = cache.get(value);
        if (cached === false) {
          return false;
        }
        if (cached === undefined) {
          const isArray = Array.isArray(value);
          if (!isArray) {
            const prototype = Object.getPrototypeOf(value);
            if (prototype !== null && prototype !== Object.prototype && Object.getPrototypeOf(prototype) !== null) {
              return false;
            }
          }
          cache.set(value, false);
          stack.push({
            value,
            keys: isArray ? value.length : Object.keys(value),
            index: 0
          });
        }
      }
      while (stack.length > 0) {
        const frame = stack[stack.length - 1];
        const keys = frame.keys;
        if (typeof keys === "number") {
          if (frame.index < keys) {
            u = frame.value[frame.index++];
            continue outer;
          }
        } else if (frame.index < keys.length) {
          u = frame.value[keys[frame.index++]];
          continue outer;
        }
        cache.set(frame.value, true);
        stack.pop();
      }
      return true;
    }
}
function isJson(u) {
  return isTree(u, isJsonLeaf);
}
var Json = /* @__PURE__ */ new Declaration([], () => (input, ast, options) => isJson(input) ? sameExit : fail5(new InvalidType(ast, input, options)), {
  representation: {
    id: "effect/schema/Json",
    payload: null
  },
  expected: "JSON value",
  toCodecJson: () => {
    return;
  },
  toCodecStringTree: () => unknownToStringTree
});
function isStringTree(u) {
  return isTree(u, isStringTreeLeaf);
}
var StringTree = /* @__PURE__ */ new Declaration([], () => (input, ast, options) => isStringTree(input) ? sameExit : fail5(new InvalidType(ast, input, options)), {
  expected: "StringTree",
  toCodecStringTree: () => {
    return;
  }
});
var unknownToStringTree = /* @__PURE__ */ new Link(StringTree, /* @__PURE__ */ passthrough2());

// node_modules/effect/dist/internal/schema/interpreter.js
var flatMapTransformation = (result, current, f) => result === sameExit ? f(current) : flatMapEager2(result, f);
function compileTransformation(transformation) {
  const apply = compileTransformationUnsafe(transformation);
  return (result, current, options) => {
    try {
      return apply(result, current, options);
    } catch (error) {
      return die3(error);
    }
  };
}
function compileTransformationUnsafe(transformation) {
  if (transformation._tag === "Middleware") {
    return (result, current, options) => {
      const transformed = result === sameExit ? transformation.decode(succeed6(toOption(current)), options) : transformation.decode(mapEager2(result, toOption), options);
      return fromOptionalEffect(transformed);
    };
  }
  const getter = transformation.decode;
  switch (getter._tag) {
    case "Passthrough":
      return (result, current) => result === sameExit ? succeed6(current) : result;
    case "Transform": {
      const transform = (value) => value === missing ? missingExit : succeed6(getter.transform(value));
      return (result, current) => flatMapTransformation(result, current, transform);
    }
    case "TransformOptional": {
      const transform = (value) => fromOptionExit(getter.transform(toOption(value)));
      return (result, current) => flatMapTransformation(result, current, transform);
    }
    case "TransformEffect":
      return (result, current, options) => flatMapTransformation(result, current, (value) => value === missing ? missingExit : getter.transform(value, options));
    case "TransformOptionalEffect":
      return (result, current, options) => flatMapTransformation(result, current, (value) => fromOptionalEffect(getter.transform(toOption(value), options)));
  }
}
var fromOptionalEffect = (effect) => flatMapEager2(effect, fromOptionExit);
var wrapEncoding = (ast, input, options, effect) => catchCause2(effect, (cause) => failCauseSync2(() => map4(cause, (issue) => new Encoding(ast, issue, input, options))));
function makeConstructorParser(descriptor, compile) {
  const transform = compileTransformation(descriptor.link.transformation);
  let sourceParser;
  return (input, options) => {
    if (input === missing)
      return missingExit;
    if (descriptor.isConstructed(input))
      return sameExit;
    const result = (sourceParser ??= compile(descriptor.link.to))(input, options);
    return transform(result, input, options);
  };
}
function withDefault(ast, parser) {
  const defaultValue = ast.context.constructorDefault;
  return (input, options) => {
    if (input !== missing && input !== undefined)
      return parser(input, options);
    const result = defaultValue;
    if (effectIsExit(result) && result._tag === "Success") {
      const local = parser(result[args], options);
      return local === sameExit ? result : local;
    }
    return flatMapEager2(wrapEncoding(ast, input, options, result), (value) => {
      const local = parser(value, options);
      return local === sameExit ? succeed6(value) : local;
    });
  };
}
function compileField(ast, compile) {
  const parser = compile(ast);
  return ast.context?.constructorDefault === undefined ? parser : withDefault(ast, parser);
}
function compile(ast, compile, compileField, base, specialize) {
  if (ast._tag === "Declaration") {
    for (const parameter of ast.typeParameters)
      compile(parameter);
  }
  const descriptor = compileField ? getConstructorDescriptor(ast) : undefined;
  const parser = descriptor ? makeConstructorParser(descriptor, compile) : base ?? ast.getParser(compile, compileField);
  const checks = ast.checks;
  const links = ast.encoding;
  const transformations = links?.map((link) => compileTransformation(link.transformation));
  const encodingChecks = ast.encodingChecks;
  if (!links && !checks && !encodingChecks) {
    return parser;
  }
  let encodingParsers;
  const parseChecks = (input, options) => {
    let result = parser(input, options);
    try {
      if (encodingChecks && !options.disableChecks) {
        if (effectIsExit(result)) {
          if (result._tag === "Success") {
            const output = result === sameExit ? input : result[args];
            if (input !== missing && output !== missing) {
              const issues = collectIssues(encodingChecks, input, undefined, ast, options);
              if (issues) {
                result = fail5(new Composite(ast, issues, input, options));
              }
            }
          }
        } else {
          result = flatMap2(result, (value) => {
            if (input !== missing && value !== missing) {
              const issues = collectIssues(encodingChecks, input, undefined, ast, options);
              if (issues) {
                return fail5(new Composite(ast, issues, input, options));
              }
            }
            return succeed5(value);
          });
        }
      }
      if (checks && !options.disableChecks) {
        if (effectIsExit(result)) {
          if (result._tag === "Success") {
            const value = result === sameExit ? input : result[args];
            if (value === missing)
              return result;
            const issues = collectIssues(checks, value, undefined, ast, options);
            if (issues) {
              result = fail5(new Composite(ast, issues, value, options));
            }
          }
        } else {
          result = flatMap2(result, (value) => {
            if (value !== missing) {
              const issues = collectIssues(checks, value, undefined, ast, options);
              if (issues) {
                return fail5(new Composite(ast, issues, value, options));
              }
            }
            return succeed5(value);
          });
        }
      }
      return result;
    } catch (error) {
      return die3(error);
    }
  };
  const parseLocal = specialize === undefined ? parseChecks : specialize(parseChecks);
  if (!links) {
    return parseLocal;
  }
  return (input, options) => {
    const parsers = encodingParsers ??= links.map((link) => compile(link.to));
    let current = input;
    let result = parsers[parsers.length - 1](input, options);
    for (let i = links.length - 1;i >= 0; i--) {
      result = transformations[i](result, current, options);
      if (i !== 0) {
        const next = parsers[i - 1];
        if (result._tag === "Success") {
          current = result[args];
          result = next(current, options);
        } else {
          result = flatMapEager2(result, (value) => {
            const nextResult = next(value, options);
            return nextResult === sameExit ? succeed6(value) : nextResult;
          });
        }
      }
    }
    if (result._tag === "Success") {
      const value = result[args];
      const local = parseLocal(value, options);
      return local === sameExit ? result : local;
    }
    result = wrapEncoding(ast, input, options, result);
    return flatMapEager2(result, (value) => {
      const local = parseLocal(value, options);
      return local === sameExit ? succeed6(value) : local;
    });
  };
}

// node_modules/effect/dist/internal/schema/compilerRegistry.js
var invalid = /* @__PURE__ */ Symbol();
var cache = /* @__PURE__ */ new WeakMap;
var compiler;
var compilerAdaptersEnabled = false;
var decodeChild = (ast) => compilerAdaptersEnabled ? lazyParser(resolve2, ast, "parser") : resolve2(ast).parser;
var makeChild = (ast) => compilerAdaptersEnabled ? lazyParser(resolve2, ast, "makeEffect") : resolve2(ast).makeEffect;
var makeField = (ast) => compileField(ast, makeChild);

class InterpretedEntry {
  ast;
  constructor(ast) {
    this.ast = ast;
  }
  get decodeEffect() {
    return this.cachedDecodeEffect ??= compile(this.ast, decodeChild);
  }
  get parser() {
    return this.decodeEffect;
  }
  get makeEffect() {
    return this.cachedMakeEffect ??= compile(this.ast, makeChild, makeField);
  }
}

class CompilerEntry extends InterpretedEntry {
  compiled;
  resolve;
  constructor(ast, compiled, resolve) {
    super(ast);
    this.compiled = compiled;
    this.resolve = resolve;
  }
  save(key, value) {
    Object.defineProperty(this, key, {
      value
    });
    return value;
  }
  operation(key) {
    const compiled = this.compiled;
    return typeof compiled === "function" ? compiled(this.ast, this.resolve, key) : compiled?.[key];
  }
  get is() {
    return this.save("is", this.operation("is"));
  }
  get decode() {
    return this.save("decode", this.operation("decode"));
  }
  get make() {
    return this.save("make", this.operation("make"));
  }
  get compiledMakeEffect() {
    return this.save("compiledMakeEffect", this.operation("makeEffect"));
  }
  get decodeEffect() {
    return this.save("decodeEffect", this.operation("decodeEffect") ?? compile(this.ast, (ast) => lazyParser(this.resolve, ast, "parser")));
  }
  get parser() {
    const decode = this.decode;
    return decode === undefined ? this.decodeEffect : this.save("parser", withDecode(decode, () => this.decodeEffect));
  }
  get makeEffect() {
    const makeEffect = this.compiledMakeEffect;
    if (makeEffect !== undefined)
      return this.save("makeEffect", makeEffect);
    const child = (ast) => lazyParser(this.resolve, ast, "makeEffect");
    return this.save("makeEffect", compile(this.ast, child, (ast) => compileField(ast, child)));
  }
}
function withDecode(fastDecode, decodeEffect) {
  let detailed;
  return (input, options) => {
    if (input !== missing) {
      try {
        const value = fastDecode(input, options);
        if (value !== invalid)
          return value === input ? sameExit : succeed6(value);
      } catch (error) {
        return die3(error);
      }
    }
    return (detailed ??= decodeEffect())(input, options);
  };
}
function lazyParser(resolve, ast, operation) {
  const entry = resolve(ast);
  if (entry.compiled === undefined || Object.hasOwn(entry, operation)) {
    return entry[operation];
  }
  let parser;
  return (input, options) => (parser ??= entry[operation])(input, options);
}
function resolve2(ast) {
  const cached = cache.get(ast);
  if (cached !== undefined)
    return cached;
  const entry = compiler === undefined ? new InterpretedEntry(ast) : new CompilerEntry(ast, compiler(ast, resolve2), resolve2);
  cache.set(ast, entry);
  return entry;
}

// node_modules/effect/dist/SchemaParser.js
function makeEffect(schema) {
  const ast = schema.ast;
  let parser;
  return (input, options) => {
    return (parser ??= runWithCompiler(constructorCompiler, toType(ast)))(input, options?.disableChecks ? options?.parseOptions ? {
      ...options.parseOptions,
      disableChecks: true
    } : {
      disableChecks: true
    } : options?.parseOptions);
  };
}
function makeOption(schema) {
  const parser = makeEffect(schema);
  return (input, options) => {
    const exit = runSyncExit2(parser(input, options));
    if (isSuccess3(exit)) {
      return some2(exit.value);
    }
    getSchemaIssueOrThrow(exit.cause, "Option adapter can only return none for schema issues");
    return none2();
  };
}
function make6(schema) {
  return makeConstructorSync(toType(schema.ast));
}
function is(schema) {
  return _is(schema.ast);
}
function makeIs(ast) {
  if (!compilerAdaptersEnabled) {
    const parser = asExit(run(ast));
    return (input) => {
      const exit = parser(input, defaultParseOptions);
      if (isSuccess3(exit))
        return true;
      getSchemaIssueOrThrow(exit.cause, "Type guard adapter can only return false for schema issues");
      return false;
    };
  }
  const entry = resolve2(ast);
  const guard = entry.is;
  if (guard !== undefined) {
    return (input) => {
      try {
        return guard(input, defaultParseOptions);
      } catch (error) {
        getSchemaIssueOrThrow(die2(error), "Type guard adapter can only return false for schema issues");
        return false;
      }
    };
  }
  const parser = entry.parser;
  return (input) => {
    const exit = runSyncExit2(parserResult(parser(input, defaultParseOptions), input));
    if (isSuccess3(exit))
      return true;
    getSchemaIssueOrThrow(exit.cause, "Type guard adapter can only return false for schema issues");
    return false;
  };
}
function _is(ast) {
  const typeAST = toType(ast);
  let guard = (input) => {
    guard = makeIs(typeAST);
    return guard(input);
  };
  return (input) => {
    return guard(input);
  };
}
function decodeUnknownEffect(schema, options) {
  const parser = run(schema.ast);
  return options === undefined ? parser : (input, overrideOptions) => parser(input, mergeParseOptions(options, overrideOptions));
}
function encodeUnknownEffect(schema, options) {
  const parser = run(flip2(schema.ast));
  return options === undefined ? parser : (input, overrideOptions) => parser(input, mergeParseOptions(options, overrideOptions));
}
var mergeParseOptions = (options, overrideOptions) => overrideOptions ? {
  ...options,
  ...overrideOptions
} : options;
var getValue = (value) => {
  if (value === missing) {
    return fail5(new InvalidValue);
  }
  return succeed5(value);
};
function run(ast) {
  return runWithCompiler(normalCompiler, ast);
}
function parserResult(result, input) {
  if (result === sameExit) {
    return succeed5(input);
  }
  if (!effectIsExit(result)) {
    return flatMapEager2(result, getValue);
  }
  return result[args] === missing ? getValue(missing) : result;
}
function runWithCompiler(compiler, ast) {
  let parser;
  return (input, options) => {
    const result = (parser ??= compiler(ast))(input, options ?? defaultParseOptions);
    if (result === sameExit) {
      return succeed5(input);
    }
    if (!effectIsExit(result)) {
      return flatMapEager2(result, getValue);
    }
    return result[args] === missing ? getValue(missing) : result;
  };
}
function asExit(parser) {
  return (input, options) => runSyncExit2(parser(input, options));
}
function runSync2(effect, message) {
  const exit = runSyncExit2(effect);
  if (isSuccess3(exit)) {
    return exit.value;
  }
  const issue = getSchemaIssueOrThrow(exit.cause, message);
  throw new Error("Schema validation failed", {
    cause: issue
  });
}
var constructorDefectMessage = "Constructor adapter can only throw schema issues";
function throwConstructorDefect(error) {
  throw new Error(constructorDefectMessage, {
    cause: die2(error)
  });
}
function makeConstructorSync(ast) {
  let entry;
  return (input, options) => constructSync(entry ??= resolve2(ast), input, options);
}
function constructSync(entry, input, options) {
  const parseOptions = options?.disableChecks ? options.parseOptions ? {
    ...options.parseOptions,
    disableChecks: true
  } : {
    disableChecks: true
  } : options?.parseOptions ?? defaultParseOptions;
  const make = entry.make;
  if (make !== undefined && input !== missing) {
    let output;
    try {
      output = make(input, parseOptions);
    } catch (error) {
      throwConstructorDefect(error);
    }
    if (output !== invalid && output !== missing)
      return output;
  }
  return runSync2(parserResult(entry.makeEffect(input, parseOptions), input), constructorDefectMessage);
}
function makeClassSync(ast, input, options, construct) {
  const entry = resolve2(ast);
  const descriptor = getConstructorDescriptor(ast);
  if (descriptor === undefined || entry.make !== undefined || entry.compiledMakeEffect !== undefined) {
    return constructSync(entry, input, options);
  }
  if (descriptor.isConstructed(input))
    return input;
  const fields = constructSync((entry.resolve ?? resolve2)(descriptor.link.to), input, options);
  try {
    return construct(fields);
  } catch (error) {
    throwConstructorDefect(error);
  }
}
var normalCompiler = (ast) => resolve2(ast).parser;
var constructorCompiler = (ast) => resolve2(ast).makeEffect;

// node_modules/effect/dist/internal/schema/make.js
var TypeId8 = "~effect/Schema/Schema";
var RebuildOptions = /* @__PURE__ */ Symbol();
var SchemaProto = {
  [TypeId8]: TypeId8,
  get make() {
    const value = make6(this);
    Object.defineProperty(this, "make", {
      value,
      enumerable: true
    });
    return value;
  },
  get makeEffect() {
    const value = makeEffect(this);
    Object.defineProperty(this, "makeEffect", {
      value,
      enumerable: true
    });
    return value;
  },
  get makeOption() {
    const value = makeOption(this);
    Object.defineProperty(this, "makeOption", {
      value,
      enumerable: true
    });
    return value;
  },
  pipe() {
    return pipeArguments(this, arguments);
  },
  annotate(annotations) {
    return this.rebuild(annotate(this.ast, annotations));
  },
  annotateKey(annotations) {
    return this.rebuild(annotateKey(this.ast, annotations));
  },
  check(...checks) {
    return this.rebuild(appendChecks(this.ast, checks));
  },
  rebuild(ast) {
    return make7(ast, this[RebuildOptions]);
  }
};
function make7(ast, options) {
  function Schema() {}
  const self = Object.setPrototypeOf(Schema, SchemaProto);
  if (options && (Object.hasOwn(options, "name") || Object.hasOwn(options, "length") || Object.hasOwn(options, "__proto__"))) {
    Object.defineProperties(self, Object.getOwnPropertyDescriptors({
      ...options
    }));
  } else {
    Object.assign(self, options);
  }
  self[RebuildOptions] = options;
  self.ast = ast;
  return self;
}

// node_modules/effect/dist/RegExp.js
var RegExp2 = globalThis.RegExp;
var escape = (string) => string.replace(/[/\\^$*+?.()|[\]{}]/g, "\\$&");

// node_modules/effect/dist/internal/schema/toEquivalence.js
var toEquivalence = /* @__PURE__ */ memoize((ast) => {
  return recur(ast);
});
function recur(ast) {
  const annotation = resolve(ast)?.["toEquivalence"];
  if (annotation) {
    return annotation(isDeclaration(ast) ? ast.typeParameters.map(recur) : []);
  }
  switch (ast._tag) {
    case "Never":
      return strictEqual();
    case "Declaration":
      return declarationEquivalence(ast);
    case "Null":
    case "Undefined":
    case "Void":
    case "Unknown":
    case "Any":
    case "String":
    case "Number":
    case "Boolean":
    case "BigInt":
    case "Symbol":
    case "Literal":
    case "UniqueSymbol":
    case "ObjectKeyword":
    case "Enum":
    case "TemplateLiteral":
      return equals;
    case "Arrays": {
      const elements = ast.elements.map(recur);
      const rest = ast.rest.map(recur);
      const [head, ...tail] = rest;
      const tailLength = tail.length;
      return make((a, b) => {
        if (!Array.isArray(a) || !Array.isArray(b)) {
          return false;
        }
        const len = a.length;
        if (len !== b.length) {
          return false;
        }
        let i = 0;
        for (;i < Math.min(len, ast.elements.length); i++) {
          if (!elements[i](a[i], b[i])) {
            return false;
          }
        }
        if (rest.length > 0) {
          for (;i < len - tailLength; i++) {
            if (!head(a[i], b[i])) {
              return false;
            }
          }
          for (let j = 0;j < tailLength; j++) {
            if (!tail[j](a[i + j], b[i + j])) {
              return false;
            }
          }
        }
        return true;
      });
    }
    case "Objects": {
      if (ast.propertySignatures.length === 0 && ast.indexSignatures.length === 0) {
        return equals;
      }
      const propertySignatures = ast.propertySignatures.map((ps) => recur(ps.type));
      const indexSignatures = ast.indexSignatures.map((is) => recur(is.type));
      return make((a, b) => {
        if (!isObject(a) || !isObject(b)) {
          return false;
        }
        for (let i = 0;i < propertySignatures.length; i++) {
          const ps = ast.propertySignatures[i];
          const name = ps.name;
          const aHas = Object.hasOwn(a, name);
          const bHas = Object.hasOwn(b, name);
          if (isOptional(ps.type)) {
            if (aHas !== bHas) {
              return false;
            }
          }
          if (aHas && bHas && !propertySignatures[i](a[name], b[name])) {
            return false;
          }
        }
        for (let i = 0;i < indexSignatures.length; i++) {
          const is = ast.indexSignatures[i];
          const aKeys = getIndexSignatureKeys(a, is.parameter);
          const bKeys = getIndexSignatureKeys(b, is.parameter);
          if (aKeys.length !== bKeys.length)
            return false;
          for (let j = 0;j < aKeys.length; j++) {
            const key = aKeys[j];
            if (!Object.hasOwn(b, key) || !indexSignatures[i](a[key], b[key])) {
              return false;
            }
          }
        }
        return true;
      });
    }
    case "Union": {
      const types = toType(ast).types;
      const index = getCandidateIndex(types);
      const compiled = types.map((candidate, i) => [_is(candidate), recur(ast.types[i])]);
      return make((a, b) => {
        const candidates = index(a, false);
        for (let i = 0;i < candidates.length; i++) {
          const [is, equivalence] = compiled[candidates[i]];
          if (is(a) && is(b)) {
            return equivalence(a, b);
          }
        }
        return false;
      });
    }
    case "Suspend": {
      let equivalence;
      return make((a, b) => (equivalence ??= toEquivalence(ast.thunk()))(a, b));
    }
  }
}
function declarationEquivalence(ast) {
  const representation = ast.annotations?.representation;
  if (representation === undefined)
    return equals;
  switch (representation.id) {
    case "effect/schema/Option": {
      const [value] = declarationTypeParameters(ast);
      return (a, b) => a._tag === b._tag && (a._tag === "None" || value(a.value, b.value));
    }
    case "effect/schema/Result": {
      const [success, failure] = declarationTypeParameters(ast);
      return (a, b) => a._tag === b._tag && (a._tag === "Success" ? success(a.success, b.success) : failure(a.failure, b.failure));
    }
    case "effect/schema/CauseReason": {
      const [error, defect] = declarationTypeParameters(ast);
      return causeReasonEquivalence(error, defect);
    }
    case "effect/schema/Cause": {
      const [error, defect] = declarationTypeParameters(ast);
      return causeEquivalence(error, defect);
    }
    case "effect/schema/Exit": {
      const [value, error, defect] = declarationTypeParameters(ast);
      const cause = causeEquivalence(error, defect);
      return (a, b) => a._tag === b._tag && (a._tag === "Success" ? value(a.value, b.value) : cause(a.cause, b.cause));
    }
    case "effect/schema/ReadonlyMap": {
      const [key, value] = declarationTypeParameters(ast);
      return makeCompareMap(key, value);
    }
    case "effect/schema/ReadonlySet":
      return makeCompareSet(declarationTypeParameters(ast)[0]);
    case "effect/schema/RegExp":
      return (a, b) => a.source === b.source && a.flags === b.flags;
    case "effect/schema/URL":
      return (a, b) => a.toString() === b.toString();
    default:
      return equals;
  }
}
function declarationTypeParameters(ast) {
  return ast.typeParameters.map(recur);
}
function causeReasonEquivalence(error, defect) {
  return (a, b) => {
    if (a._tag !== b._tag)
      return false;
    switch (a._tag) {
      case "Fail":
        return error(a.error, b.error);
      case "Die":
        return defect(a.defect, b.defect);
      case "Interrupt":
        return a.fiberId === b.fiberId;
    }
  };
}
function causeEquivalence(error, defect) {
  const reasons = Array_(causeReasonEquivalence(error, defect));
  return (a, b) => reasons(a.reasons, b.reasons);
}

// node_modules/effect/dist/Struct.js
var pick = /* @__PURE__ */ dual(2, (self, keys) => {
  return buildStruct(self, (k, v) => hasPropertyKey(keys, k) ? [k, v] : undefined);
});
var omit = /* @__PURE__ */ dual(2, (self, keys) => {
  return buildStruct(self, (k, v) => !hasPropertyKey(keys, k) ? [k, v] : undefined);
});
var lambda = (f) => f;
function hasPropertyKey(keys, key) {
  return keys.some((candidate) => candidate === key || typeof candidate === "number" && String(candidate) === key);
}
function buildStruct(source, f) {
  const out = {};
  for (const k of Reflect.ownKeys(source)) {
    if (!Object.prototype.propertyIsEnumerable.call(source, k))
      continue;
    const res = f(k, source[k]);
    if (res) {
      const [nk, nv] = res;
      assignProperty(out, nk, nv);
    }
  }
  return out;
}

// node_modules/effect/dist/internal/schemaError.js
var SchemaErrorTypeId = "~effect/Schema/SchemaError";
function isSchemaError(u) {
  return hasProperty(u, SchemaErrorTypeId) && u[SchemaErrorTypeId] === SchemaErrorTypeId;
}

// node_modules/effect/dist/Schema.js
var TypeId9 = TypeId8;
function declareConstructor() {
  return (typeParameters, run, annotations) => {
    return make8(new Declaration(typeParameters.map(getAST), (typeParameters) => run(typeParameters.map((ast) => make8(ast))), annotations));
  };
}
function declare(is, annotations) {
  return declareConstructor()([], () => (input, ast, options) => is(input) ? succeed5(input) : fail5(new InvalidType(ast, input, options)), annotations);
}
function annotate2(annotations) {
  return (self) => self.annotate(annotations);
}
class SchemaError extends (/* @__PURE__ */ TaggedError2("SchemaError")) {
  [SchemaErrorTypeId] = SchemaErrorTypeId;
  constructor(issue) {
    const stackTraceLimit = getStackTraceLimit();
    setStackTraceLimit(0);
    try {
      super({
        issue
      });
    } finally {
      setStackTraceLimit(stackTraceLimit);
    }
  }
  get message() {
    return defaultFormatter(this.issue);
  }
  toJSON() {
    return {
      _tag: this._tag,
      message: this.message
    };
  }
  [NodeInspectSymbol]() {
    return this.toJSON();
  }
  toString() {
    return `SchemaError(${this.message})`;
  }
}
function isSchemaError2(u) {
  return isSchemaError(u);
}
function fromIssueEffect(self) {
  if (effectIsExit(self)) {
    return fromIssueExit(self);
  }
  return catchCause2(self, (cause) => failCauseSync2(() => map4(cause, (issue) => new SchemaError(issue))));
}
function fromIssueExit(exit) {
  return isSuccess3(exit) ? exit : failCause2(map4(exit.cause, (issue) => new SchemaError(issue)));
}
function getSchemaErrorOrThrow(cause, message) {
  let schemaError;
  for (const reason of cause.reasons) {
    if (!isFailReason2(reason) || !isSchemaError2(reason.error)) {
      throw new globalThis.Error(message, {
        cause
      });
    }
    schemaError ??= reason.error;
  }
  if (schemaError === undefined) {
    throw new globalThis.Error(message, {
      cause
    });
  }
  return schemaError;
}
function runSchemaErrorSync(self) {
  const exit = runSyncExit2(self);
  if (isSuccess3(exit)) {
    return exit.value;
  }
  throw getSchemaErrorOrThrow(exit.cause, "Sync adapter can only throw schema errors");
}
function decodeUnknownEffect2(schema, options) {
  const parser = decodeUnknownEffect(schema, options);
  return (input, options) => {
    return fromIssueEffect(parser(input, options));
  };
}
function encodeUnknownEffect2(schema, options) {
  const parser = encodeUnknownEffect(schema, options);
  return (input, options) => {
    return fromIssueEffect(parser(input, options));
  };
}
function encodeUnknownSync(schema, options) {
  const parser = encodeUnknownEffect2(schema, options);
  return (input, options) => {
    return runSchemaErrorSync(parser(input, options));
  };
}
var encodeSync = encodeUnknownSync;
var make8 = make7;
function isSchema(u) {
  return hasProperty(u, TypeId9) && u[TypeId9] === TypeId9;
}
var optionalKey2 = /* @__PURE__ */ lambda((schema) => make8(optionalKey(schema.ast), {
  schema
}));
var optional2 = /* @__PURE__ */ lambda((self) => {
  const schema = UndefinedOr(self);
  return make8(optional(self.ast), {
    schema
  });
});
var toType2 = /* @__PURE__ */ lambda((schema) => make8(toType(schema.ast), {
  schema
}));
var toEncoded2 = /* @__PURE__ */ lambda((schema) => make8(toEncoded(schema.ast), {
  schema
}));
function Literal2(literal) {
  const out = make8(new Literal(literal), {
    literal,
    transform(to) {
      return out.pipe(decodeTo2(Literal2(to), {
        decode: transform(() => to),
        encode: transform(() => literal)
      }));
    }
  });
  return out;
}
function templateLiteralParts(parts) {
  return parts.map((part) => isSchema(part) ? part.ast : new Literal(part));
}
function TemplateLiteral2(parts) {
  return make8(new TemplateLiteral(templateLiteralParts(parts)), {
    parts
  });
}
var Any2 = /* @__PURE__ */ make8(any);
var Unknown2 = /* @__PURE__ */ make8(unknown);
var Null2 = /* @__PURE__ */ make8(null_);
var Undefined2 = /* @__PURE__ */ make8(undefined_2);
var String5 = /* @__PURE__ */ make8(string2);
var Number5 = /* @__PURE__ */ make8(number2);
var Boolean3 = /* @__PURE__ */ make8(boolean);
function makeStruct(ast, fields) {
  return make8(ast, {
    fields,
    mapFields(f, options) {
      const fields = f(this.fields);
      return makeStruct(struct(fields, options?.unsafePreserveChecks ? this.ast.checks : undefined), fields);
    }
  });
}
function Struct(fields) {
  return makeStruct(struct(fields, undefined), fields);
}
function Record(key, value) {
  return make8(record(key.ast, value.ast), {
    key,
    value
  });
}
function StructWithRest(schema, records) {
  return make8(structWithRest(schema.ast, records.map(getAST)), {
    schema,
    records
  });
}
var ArraySchema = /* @__PURE__ */ lambda((schema) => make8(new Arrays(false, [], [schema.ast]), {
  value: schema
}));
var NonEmptyArray = /* @__PURE__ */ lambda((schema) => make8(new Arrays(false, [schema.ast], [schema.ast]), {
  value: schema
}));
function makeUnion(ast, members) {
  return make8(ast, {
    members,
    mapMembers(f, options) {
      const members = f(this.members);
      return makeUnion(union(members, this.ast.options, options?.unsafePreserveChecks ? this.ast.checks : undefined), members);
    }
  });
}
function Union2(members, options) {
  return makeUnion(union(members, options, undefined), members);
}
function Literals(literals) {
  const members = literals.map(Literal2);
  return make8(union(members, undefined, undefined), {
    literals,
    members,
    mapMembers(f) {
      return Union2(f(this.members));
    },
    pick(literals) {
      return Literals(literals);
    },
    transform(to) {
      return Union2(members.map((member, index) => member.transform(to[index])));
    }
  });
}
var NullOr = /* @__PURE__ */ lambda((self) => Union2([self, Null2]));
var UndefinedOr = /* @__PURE__ */ lambda((self) => Union2([self, Undefined2]));
function suspend3(f) {
  return make8(new Suspend(() => f().ast));
}
function check(...checks) {
  return (self) => self.check(...checks);
}
function brand(identifier) {
  return (schema) => make8(schema.ast, {
    schema,
    identifier
  });
}
function decodeTo2(to, transformation) {
  return (from) => {
    return make8(decodeTo(from.ast, to.ast, transformation ? makeTransformation(transformation) : passthrough2()), {
      from,
      to
    });
  };
}
function linkDecoding() {
  return (to, decode) => link()(to, {
    decode,
    encode: forbiddenEncoding
  });
}
function encodeTo(to, transformation) {
  return (from) => {
    return transformation ? decodeTo2(from, transformation)(to) : decodeTo2(from)(to);
  };
}
function withConstructorDefault2(defaultValue) {
  return (schema) => make8(withConstructorDefault(schema.ast, defaultValue), {
    schema
  });
}
function tag(literal) {
  return Literal2(literal).pipe(withConstructorDefault2(succeed5(literal)));
}
function TaggedStruct(value, fields) {
  return Struct({
    _tag: tag(value),
    ...fields
  });
}
function toTaggedUnion(tag) {
  return (self) => {
    const cases = {};
    const discriminants = [];
    const discriminantKeys = new Set;
    const guards = {};
    const isAnyOf = (keys) => (value) => keys.includes(value[tag]);
    walk(self);
    return Object.assign(self, {
      tag,
      cases,
      discriminants,
      isAnyOf,
      guards,
      match,
      matchOrElse
    });
    function walk(schema) {
      const ast = schema.ast;
      if (isUnion(ast) && "members" in schema && globalThis.Array.isArray(schema.members) && schema.members.every(isSchema)) {
        return schema.members.forEach(walk);
      }
      const sentinels = collectSentinels(ast);
      if (sentinels.length > 0) {
        const literal = sentinels.find((s) => s.key === tag)?.literal;
        if (isPropertyKey(literal)) {
          const key = typeof literal === "number" ? globalThis.String(literal) : literal;
          if (discriminantKeys.has(key)) {
            throw new globalThis.Error(`Duplicate discriminant: ${globalThis.String(literal)}`);
          }
          discriminantKeys.add(key);
          discriminants.push(literal);
          assignProperty(cases, literal, schema);
          assignProperty(guards, literal, is(toType2(schema)));
          return;
        }
      }
      throw new globalThis.Error("No literal or unique symbol found");
    }
    function match() {
      if (arguments.length === 1) {
        const cases = arguments[0];
        return function(value) {
          const key = value[tag];
          const handler = Object.hasOwn(cases, key) ? cases[key] : undefined;
          return handler(value);
        };
      }
      const value = arguments[0];
      const cases = arguments[1];
      const key = value[tag];
      const handler = Object.hasOwn(cases, key) ? cases[key] : undefined;
      return handler(value);
    }
    function matchOrElse() {
      if (arguments.length === 2) {
        const cases = arguments[0];
        const orElse = arguments[1];
        return function(value) {
          const key = value[tag];
          const handler = Object.hasOwn(cases, key) ? cases[key] ?? orElse : orElse;
          return handler(value);
        };
      }
      const value = arguments[0];
      const cases = arguments[1];
      const orElse = arguments[2];
      const key = value[tag];
      const handler = Object.hasOwn(cases, key) ? cases[key] ?? orElse : orElse;
      return handler(value);
    }
  };
}
function instanceOf(constructor, annotations) {
  return declare((u) => u instanceof constructor, annotations);
}
function link() {
  return (encodeTo, transformation) => {
    return new Link(encodeTo.ast, makeTransformation(transformation));
  };
}
var makeFilter2 = makeFilter;
var TRIMMED_PATTERN = "^\\S[\\s\\S]*\\S$|^\\S$|^$";
function isTrimmed(annotations) {
  const regExp = new globalThis.RegExp(TRIMMED_PATTERN);
  return makeFilter2((s) => s.trim() === s, {
    expected: "a string with no leading or trailing whitespace",
    representation: {
      id: "effect/schema/isTrimmed",
      payload: null
    },
    toJsonSchema: () => ({
      pattern: regExp.source
    }),
    toCode: () => ({
      runtime: "Schema.isTrimmed()"
    }),
    arbitraryConstraint: {
      patterns: [{
        source: TRIMMED_PATTERN,
        flags: ""
      }]
    },
    ...annotations
  });
}
function isPattern2(regExp, annotations) {
  const source = regExp.source;
  const flags = regExp.flags;
  const canExport = /^[dg]*uy?$/.test(flags);
  const runtimeRegExp = flags === "" ? `new globalThis.RegExp(${format(source)})` : `new globalThis.RegExp(${format(source)}, ${format(flags)})`;
  return isPattern(regExp, {
    toJsonSchema: () => canExport ? {
      pattern: flags.endsWith("y") ? `^(?:${source})` : source
    } : [{}, true],
    toCode: () => ({
      runtime: `Schema.isPattern(${runtimeRegExp})`
    }),
    ...annotations
  });
}
function isBase64(annotations) {
  const pattern = "^([0-9a-zA-Z+/]{4})*(([0-9a-zA-Z+/]{2}==)|([0-9a-zA-Z+/]{3}=))?$";
  const regExp = /^[0-9a-zA-Z+/]*={0,2}$/;
  return makeFilter2((s) => s.length % 4 === 0 && regExp.test(s), {
    expected: "a base64 encoded string",
    representation: {
      id: "effect/schema/isBase64",
      payload: null
    },
    toJsonSchema: () => ({
      pattern
    }),
    arbitraryConstraint: {
      patterns: [{
        source: pattern,
        flags: ""
      }]
    },
    toCode: () => ({
      runtime: "Schema.isBase64()"
    }),
    ...annotations
  });
}
function literalToJsonSchema(literal, original, pattern) {
  if (literal.length === 0)
    return original.length === 0 ? {} : [{}, true];
  const constraint = {
    pattern: new globalThis.RegExp(pattern).source
  };
  return literal === original ? constraint : [constraint, true];
}
function isStartingWith(startsWith, annotations) {
  const formatted = JSON.stringify(startsWith);
  const regExp = new globalThis.RegExp(`^${escape(startsWith)}`);
  const jsonSchemaLiteral = startsWith.replace(/[\uD800-\uDBFF]$/, "");
  return makeFilter2((s) => s.startsWith(startsWith), {
    expected: `a string starting with ${formatted}`,
    representation: {
      id: "effect/schema/isStartingWith",
      payload: {
        startsWith
      }
    },
    toJsonSchema: () => literalToJsonSchema(jsonSchemaLiteral, startsWith, `^${escape(jsonSchemaLiteral)}`),
    toCode: () => ({
      runtime: `Schema.isStartingWith(${format(startsWith)})`
    }),
    arbitraryConstraint: {
      patterns: [{
        source: regExp.source,
        flags: regExp.flags
      }]
    },
    ...annotations
  });
}
var Finite = /* @__PURE__ */ make8(finite);
function makeIsGreaterThan(options) {
  const gt = isGreaterThan(options.order);
  const formatter = options.formatter ?? format;
  return (exclusiveMinimum, annotations) => {
    return makeFilter2((input) => gt(input, exclusiveMinimum), {
      expected: `a value greater than ${formatter(exclusiveMinimum)}`,
      arbitraryConstraint: {
        order: options.order,
        minimum: exclusiveMinimum,
        exclusiveMinimum: true
      },
      ...options.annotate?.(exclusiveMinimum),
      ...annotations
    });
  };
}
function makeIsGreaterThanOrEqualTo(options) {
  const gte = isGreaterThanOrEqualTo(options.order);
  const formatter = options.formatter ?? format;
  return (minimum, annotations) => {
    return makeFilter2((input) => gte(input, minimum), {
      expected: `a value greater than or equal to ${formatter(minimum)}`,
      arbitraryConstraint: {
        order: options.order,
        minimum
      },
      ...options.annotate?.(minimum),
      ...annotations
    });
  };
}
function makeIsLessThanOrEqualTo(options) {
  const lte = isLessThanOrEqualTo(options.order);
  const formatter = options.formatter ?? format;
  return (maximum, annotations) => {
    return makeFilter2((input) => lte(input, maximum), {
      expected: `a value less than or equal to ${formatter(maximum)}`,
      arbitraryConstraint: {
        order: options.order,
        maximum
      },
      ...options.annotate?.(maximum),
      ...annotations
    });
  };
}
function makeIsBetween(deriveOptions) {
  const greaterThanOrEqualTo = isGreaterThanOrEqualTo(deriveOptions.order);
  const greaterThan = isGreaterThan(deriveOptions.order);
  const lessThanOrEqualTo = isLessThanOrEqualTo(deriveOptions.order);
  const lessThan = isLessThan(deriveOptions.order);
  const formatter = deriveOptions.formatter ?? format;
  return (options, annotations) => {
    const gte = options.exclusiveMinimum ? greaterThan : greaterThanOrEqualTo;
    const lte = options.exclusiveMaximum ? lessThan : lessThanOrEqualTo;
    return makeFilter2((input) => gte(input, options.minimum) && lte(input, options.maximum), {
      expected: `a value between ${formatter(options.minimum)}${options.exclusiveMinimum ? " (excluded)" : ""} and ${formatter(options.maximum)}${options.exclusiveMaximum ? " (excluded)" : ""}`,
      arbitraryConstraint: {
        order: deriveOptions.order,
        minimum: options.minimum,
        maximum: options.maximum,
        ...options.exclusiveMinimum && {
          exclusiveMinimum: true
        },
        ...options.exclusiveMaximum && {
          exclusiveMaximum: true
        }
      },
      ...deriveOptions.annotate?.(options),
      ...annotations
    });
  };
}
function encodeNumberPayload(number) {
  if (!globalThis.Number.isFinite(number)) {
    throw new globalThis.RangeError(`Expected a finite number, got ${format(number)}`);
  }
  return number;
}
var isGreaterThan3 = /* @__PURE__ */ makeIsGreaterThan({
  order: Number2,
  annotate: (exclusiveMinimum) => ({
    representation: {
      id: "effect/schema/isGreaterThan",
      payload: {
        exclusiveMinimum: encodeNumberPayload(exclusiveMinimum)
      }
    },
    toJsonSchema: () => ({
      exclusiveMinimum
    }),
    toCode: () => ({
      runtime: `Schema.isGreaterThan(${format(exclusiveMinimum)})`
    })
  })
});
var isGreaterThanOrEqualTo3 = /* @__PURE__ */ makeIsGreaterThanOrEqualTo({
  order: Number2,
  annotate: (minimum) => ({
    representation: {
      id: "effect/schema/isGreaterThanOrEqualTo",
      payload: {
        minimum: encodeNumberPayload(minimum)
      }
    },
    toJsonSchema: () => ({
      minimum
    }),
    toCode: () => ({
      runtime: `Schema.isGreaterThanOrEqualTo(${format(minimum)})`
    })
  })
});
var isLessThanOrEqualTo3 = /* @__PURE__ */ makeIsLessThanOrEqualTo({
  order: Number2,
  annotate: (maximum) => ({
    representation: {
      id: "effect/schema/isLessThanOrEqualTo",
      payload: {
        maximum: encodeNumberPayload(maximum)
      }
    },
    toJsonSchema: () => ({
      maximum
    }),
    toCode: () => ({
      runtime: `Schema.isLessThanOrEqualTo(${format(maximum)})`
    })
  })
});
var isBetween = /* @__PURE__ */ makeIsBetween({
  order: Number2,
  annotate: (options) => {
    const exclusiveMinimum = options.exclusiveMinimum ? true : undefined;
    const exclusiveMaximum = options.exclusiveMaximum ? true : undefined;
    const payload = {
      minimum: encodeNumberPayload(options.minimum),
      maximum: encodeNumberPayload(options.maximum),
      ...exclusiveMinimum && {
        exclusiveMinimum
      },
      ...exclusiveMaximum && {
        exclusiveMaximum
      }
    };
    return {
      representation: {
        id: "effect/schema/isBetween",
        payload
      },
      toJsonSchema: () => ({
        [exclusiveMinimum ? "exclusiveMinimum" : "minimum"]: options.minimum,
        [exclusiveMaximum ? "exclusiveMaximum" : "maximum"]: options.maximum
      }),
      toCode: () => ({
        runtime: `Schema.isBetween({ minimum: ${format(options.minimum)}, maximum: ${format(options.maximum)}, exclusiveMinimum: ${format(exclusiveMinimum)}, exclusiveMaximum: ${format(exclusiveMaximum)} })`
      })
    };
  }
});
function isInt(annotations) {
  return makeFilter2((n) => globalThis.Number.isSafeInteger(n), {
    expected: "an integer",
    representation: {
      id: "effect/schema/isInt",
      payload: null
    },
    toJsonSchema: () => ({
      type: "integer",
      minimum: globalThis.Number.MIN_SAFE_INTEGER,
      maximum: globalThis.Number.MAX_SAFE_INTEGER
    }),
    toCode: () => ({
      runtime: "Schema.isInt()"
    }),
    arbitraryConstraint: {
      number: "integer"
    },
    ...annotations
  });
}
var Int = /* @__PURE__ */ Number5.check(/* @__PURE__ */ isInt());
function makeIsMinLength(minLength, minCodePoints, annotations) {
  return makeFilter2((input) => input.length >= minLength, {
    expected: `a value with a length of at least ${minLength}`,
    representation: {
      id: "effect/schema/isMinLength",
      payload: {
        minLength
      }
    },
    toJsonSchema: ({
      type
    }) => type === "string" ? minLength <= 1 ? {
      minLength: minCodePoints
    } : [{
      minLength: minCodePoints
    }, true] : type === "array" ? {
      minItems: minLength
    } : type === undefined ? [{
      minLength: minCodePoints,
      minItems: minLength
    }, true] : [{}, true],
    toCode: () => ({
      runtime: `Schema.isMinLength(${minLength})`
    }),
    [STRUCTURAL_ANNOTATION_KEY]: true,
    arbitraryConstraint: {
      minLength
    },
    ...annotations
  });
}
function isNonEmpty(annotations) {
  return makeIsMinLength(1, 1, annotations);
}
var getErrorOptionsKey = (options) => (options?.includeStack === true ? 1 : 0) | (options?.excludeCause === true ? 2 : 0);
var getErrorOptions = (key) => {
  switch (key) {
    case 0:
      return;
    case 1:
      return {
        includeStack: true
      };
    case 2:
      return {
        excludeCause: true
      };
    case 3:
      return {
        includeStack: true,
        excludeCause: true
      };
  }
};
var defectSchemaCache = [];
function Defect(options) {
  const key = getErrorOptionsKey(options);
  const cached = defectSchemaCache[key];
  if (cached !== undefined) {
    return cached;
  }
  const schema = Json2.pipe(decodeTo2(Unknown2, defectFromJson(getErrorOptions(key))));
  defectSchemaCache[key] = schema;
  return schema;
}
var RegExp3 = /* @__PURE__ */ instanceOf(globalThis.RegExp, {
  representation: {
    id: "effect/schema/RegExp",
    payload: null
  },
  toCode: () => ({
    runtime: `Schema.RegExp`,
    Type: `globalThis.RegExp`
  }),
  expected: "RegExp",
  toCodecJson: () => link()(Struct({
    source: String5,
    flags: String5
  }), transformEffect2({
    decode: (e, options) => try_2({
      try: () => new globalThis.RegExp(e.source, e.flags),
      catch: () => new InvalidValue({
        expected: "valid RegExp source and flags"
      }, e, options)
    }),
    encode: (regExp) => succeed5({
      source: regExp.source,
      flags: regExp.flags
    })
  }))
});
var URLString = /* @__PURE__ */ String5.annotate({
  expected: "a string that will be decoded as a URL"
});
var URL2 = /* @__PURE__ */ instanceOf(globalThis.URL, {
  representation: {
    id: "effect/schema/URL",
    payload: null
  },
  toCode: () => ({
    runtime: `Schema.URL`,
    Type: `globalThis.URL`
  }),
  expected: "URL",
  toCodecJson: () => link()(URLString, urlFromString)
});
var JsonString = /* @__PURE__ */ String5.annotate({
  expected: "a string that will be decoded as JSON"
});
function fromJsonString2(schema, options) {
  return JsonString.pipe(decodeTo2(schema, fromJsonString(options)));
}
var File = /* @__PURE__ */ instanceOf(globalThis.File, {
  representation: {
    id: "effect/schema/File",
    payload: null
  },
  toCode: () => ({
    runtime: `Schema.File`,
    Type: `globalThis.File`
  }),
  expected: "File",
  toCodecJson: () => link()(Struct({
    data: String5.check(isBase64()),
    type: String5,
    name: String5,
    lastModified: Int
  }), transformEffect2({
    decode: (e, options) => match2(decode(e.data), {
      onFailure: () => fail5(new InvalidValue({
        expected: "a valid Base64 string"
      }, e.data, options)),
      onSuccess: (bytes) => {
        const buffer = new globalThis.Uint8Array(bytes);
        return succeed5(new globalThis.File([buffer], e.name, {
          type: e.type,
          lastModified: e.lastModified
        }));
      }
    }),
    encode: (file, options) => tryPromise2({
      try: async () => {
        const bytes = new globalThis.Uint8Array(await file.arrayBuffer());
        return {
          data: encode(bytes),
          type: file.type,
          name: file.name,
          lastModified: file.lastModified
        };
      },
      catch: () => new InvalidValue({
        expected: "a readable File"
      }, file, options)
    })
  }))
});
var URLSearchParams2 = /* @__PURE__ */ instanceOf(globalThis.URLSearchParams, {
  representation: {
    id: "effect/schema/URLSearchParams",
    payload: null
  },
  toCode: () => ({
    runtime: `Schema.URLSearchParams`,
    Type: `globalThis.URLSearchParams`
  }),
  expected: "URLSearchParams",
  toCodecJson: () => link()(String5.annotate({
    expected: "a query string that will be decoded as URLSearchParams"
  }), transform2({
    decode: (e) => new globalThis.URLSearchParams(e),
    encode: (params) => params.toString()
  }))
});
var Trimmed = /* @__PURE__ */ String5.check(/* @__PURE__ */ isTrimmed());
var Trim = /* @__PURE__ */ String5.annotate({
  expected: "a string that will be decoded as a trimmed string"
}).pipe(/* @__PURE__ */ decodeTo2(Trimmed, /* @__PURE__ */ trim3()));
var Base64String = /* @__PURE__ */ String5.annotate({
  expected: "a base64 encoded string that will be decoded as Uint8Array",
  format: "byte",
  contentEncoding: "base64"
});
var Uint8Array2 = /* @__PURE__ */ instanceOf(globalThis.Uint8Array, {
  representation: {
    id: "effect/schema/Uint8Array",
    payload: null
  },
  toCode: () => ({
    runtime: `Schema.Uint8Array`,
    Type: `globalThis.Uint8Array`
  }),
  expected: "Uint8Array",
  toCodecJson: () => link()(Base64String, uint8ArrayFromBase64String)
});
var dateTimeUtcFromString = /* @__PURE__ */ transformEffect2({
  decode: (s, options) => {
    return match(make5(s), {
      onNone: () => fail5(new InvalidValue({
        expected: "a valid UTC DateTime string"
      }, s, options)),
      onSome: (result) => succeed5(toUtc2(result))
    });
  },
  encode: (utc) => succeed5(formatIso2(utc))
});
var arbitraryMinimumDateTimestamp = -8640000000000000;
var arbitraryMaximumDateTimestamp = 8640000000000000;
var arbitraryMinimumZonedDateTimeTimestamp = arbitraryMinimumDateTimestamp + 14 * 60 * 60 * 1000;
var arbitraryMaximumZonedDateTimeTimestamp = arbitraryMaximumDateTimestamp - 14 * 60 * 60 * 1000;
var arbitraryMinimumTimeZoneOffset = -12 * 60 * 60 * 1000;
var arbitraryMaximumTimeZoneOffset = 14 * 60 * 60 * 1000;
function dateTimeArbitraryBounds(constraint, domainMinimum, domainMaximum) {
  const minimum = Math.max(domainMinimum, constraint?.minimum === undefined ? domainMinimum : constraint.minimum.epochMilliseconds + (constraint.exclusiveMinimum === true ? 1 : 0));
  const maximum = Math.min(domainMaximum, constraint?.maximum === undefined ? domainMaximum : constraint.maximum.epochMilliseconds - (constraint.exclusiveMaximum === true ? 1 : 0));
  return minimum <= maximum ? [minimum, maximum] : [domainMinimum, domainMaximum];
}
function dateTimeArbitraryInteger(minimum, maximum) {
  return Int.check(isBetween({
    minimum,
    maximum
  }));
}
var DateTimeUtc = /* @__PURE__ */ declare((u) => isDateTime2(u) && isUtc2(u), {
  representation: {
    id: "effect/schema/DateTimeUtc",
    payload: null
  },
  toCode: () => ({
    runtime: `Schema.DateTimeUtc`,
    Type: `DateTime.Utc`,
    importDeclarations: [`import * as DateTime from "effect/DateTime"`]
  }),
  expected: "DateTime.Utc",
  toCodecArbitrary: ({
    constraint
  }) => {
    const [minimum, maximum] = dateTimeArbitraryBounds(constraint, arbitraryMinimumDateTimestamp, arbitraryMaximumDateTimestamp);
    return linkDecoding()(dateTimeArbitraryInteger(minimum, maximum), transform(makeUnsafe3));
  },
  toCodecJson: () => link()(String5, dateTimeUtcFromString),
  toFormatter: () => (utc) => utc.toString()
});
var immerable = /* @__PURE__ */ globalThis.Symbol.for("immer-draftable");
var payloadToken = {};
function makeClass(Inherited, identifier, struct2, annotations, proto) {
  const getClassSchema = getClassSchemaFactory(struct2, identifier, annotations);
  const ClassTypeId = getClassTypeId(identifier);
  const out = class extends Inherited {
    constructor(...[input, options]) {
      const internalOptions = options;
      const payload = internalOptions?.["~payload"];
      const value = payload?.token === payloadToken ? payload.value : struct2.make(input ?? {}, options);
      super(value, {
        ...options,
        disableChecks: true,
        "~payload": {
          token: payloadToken,
          value
        }
      });
    }
    static [TypeId9] = TypeId9;
    get [ClassTypeId]() {
      return ClassTypeId;
    }
    static [immerable] = true;
    static identifier = identifier;
    static fields = struct2.fields;
    static get ast() {
      return getClassSchema(this).ast;
    }
    static pipe() {
      return pipeArguments(this, arguments);
    }
    static rebuild(ast) {
      return getClassSchema(this).rebuild(ast);
    }
    static make(input, options) {
      return makeClassSync(toType(getClassSchema(this).ast), input ?? {}, options, (fields) => makeClassTrusted(this, fields));
    }
    static makeOption(input, options) {
      return makeOption(getClassSchema(this))(input ?? {}, options);
    }
    static makeEffect(input, options) {
      return getClassSchema(this).makeEffect(input ?? {}, options);
    }
    static annotate(annotations) {
      return this.rebuild(annotate(this.ast, annotations));
    }
    static annotateKey(annotations) {
      return this.rebuild(annotateKey(this.ast, annotations));
    }
    static check(...checks) {
      return this.rebuild(appendChecks(this.ast, checks));
    }
    static extend(identifier2) {
      return (schema, annotations) => {
        const extension = isStruct(schema) ? schema : Struct(schema);
        const fields = {
          ...struct2.fields,
          ...extension.fields
        };
        const ast = struct(fields, struct2.ast.checks, {
          identifier: identifier2
        });
        return makeClass(this, identifier2, makeStruct(appendChecks(ast, extension.ast.checks), fields), annotations, proto);
      };
    }
    static mapFields(f, options) {
      return struct2.mapFields(f, options);
    }
  };
  if (proto !== undefined) {
    Object.assign(out.prototype, proto(identifier));
  }
  return out;
}
function makeClassTrusted(self, fields) {
  return new self(fields, {
    "~payload": {
      token: payloadToken,
      value: fields
    }
  });
}
function getClassTransformation(self) {
  return new Transformation(transform((input) => makeClassTrusted(self, input)), passthrough());
}
function getClassTypeId(identifier) {
  return `~effect/Schema/Class/${identifier}`;
}
function getClassSchemaFactory(from, identifier, annotations) {
  let memo;
  return (self) => {
    if (memo !== undefined) {
      return memo;
    }
    const ClassTypeId = getClassTypeId(identifier);
    const isClassValue = (input) => input instanceof self || hasProperty(input, ClassTypeId);
    const transformation = getClassTransformation(self);
    const to = make8(new Declaration([from.ast], () => (input, ast, options) => {
      return isClassValue(input) ? succeed5(input) : fail5(new InvalidType(ast, input, options));
    }, {
      identifier,
      [CONSTRUCTOR_ANNOTATION_KEY]: ([from]) => ({
        isConstructed: isClassValue,
        link: new Link(from, transformation)
      }),
      toCodec: ([from]) => new Link(from.ast, transformation),
      toEquivalence: ([from]) => from,
      toFormatter: ([from]) => (t) => `${self.identifier}(${from(t)})`,
      [SENTINELS_ANNOTATION_KEY]: collectSentinels(from.ast),
      ...annotations
    }));
    return memo = decodeTo2(to, transformation)(from);
  };
}
function isStruct(schema) {
  return isSchema(schema);
}
var Class3 = (identifier) => (schema, annotations) => {
  const struct = isStruct(schema) ? schema : Struct(schema);
  return makeClass(Class2, identifier, struct, annotations, (identifier) => ({
    toString() {
      return `${identifier}(${format({
        ...this
      })})`;
    }
  }));
};
var Error3 = (identifier) => (schema, annotations) => {
  const struct = isStruct(schema) ? schema : Struct(schema);
  const self = makeClass(Error2, identifier, struct, annotations, (identifier) => ({
    name: identifier
  }));
  return self;
};
var TaggedError3 = (identifier) => {
  return (tagValue, schema, annotations) => {
    const struct = isStruct(schema) ? schema.mapFields((fields) => ({
      _tag: tag(tagValue),
      ...fields
    }), {
      unsafePreserveChecks: true
    }) : TaggedStruct(tagValue, schema);
    return Error3(identifier ?? tagValue)(struct, annotations);
  };
};
function toEquivalence2(schema) {
  return toEquivalence(schema.ast);
}
var Json2 = /* @__PURE__ */ make8(/* @__PURE__ */ annotate(Json, {
  toCode: () => ({
    runtime: "Schema.Json",
    Type: "Schema.Json"
  })
}));
// node_modules/@opencode/schema/dist/schema.js
var PositiveInt = Int.check(isGreaterThan3(0));
var NonNegativeInt = Int.check(isGreaterThanOrEqualTo3(0));
var RelativePath = String5.pipe(brand("RelativePath"), annotate2({ identifier: "RelativePath" }));
var AbsolutePath = String5.pipe(brand("AbsolutePath"), annotate2({ identifier: "AbsolutePath" }));
var optional3 = (schema) => optionalKey2(schema).pipe(decodeTo2(optional2(toType2(schema)), {
  decode: passthrough({ strict: false }),
  encode: transformOptional(filter((value) => value !== undefined))
}));
var withStatics = (schema, methods) => Object.defineProperties(schema, Object.getOwnPropertyDescriptors(methods));
var statics = (methods) => (schema) => withStatics(schema, methods(schema));
var DateTimeUtcFromMillis = Finite.pipe(decodeTo2(DateTimeUtc, {
  decode: transform((value) => makeUnsafe3(value)),
  encode: transform((value) => toEpochMillis2(value))
}));

// node_modules/@opencode/schema/dist/identifier.js
var length = 26;
var chars = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
var lastTimestamp = 0;
var counter = 0;
function ascending() {
  return create(false);
}
function descending() {
  return create(true);
}
function create(descending, timestamp = Date.now()) {
  if (timestamp !== lastTimestamp) {
    lastTimestamp = timestamp;
    counter = 0;
  }
  counter++;
  const current = BigInt(timestamp) * 0x1000n + BigInt(counter);
  const value = descending ? ~current : current;
  const time = Array.from({ length: 6 }, (_, index) => Number(value >> BigInt(40 - 8 * index) & 0xffn).toString(16).padStart(2, "0")).join("");
  const bytes = crypto.getRandomValues(new Uint8Array(length - 12));
  return time + Array.from(bytes, (byte) => chars[byte % 62]).join("");
}
// node_modules/@opencode/schema/dist/project-id.js
var ProjectID = String5.pipe(brand("Project.ID"), annotate2({ identifier: "Project.ID" }), statics((schema) => ({ global: schema.make("global") })));

// node_modules/@opencode/schema/dist/workspace-id.js
var WorkspaceID = String5.check(isPattern2(/^wrk_[A-Za-z0-9_-]+$/u)).pipe(brand("Workspace.ID"), annotate2({ identifier: "Workspace.ID" }), statics((schema) => {
  const create = () => schema.make("wrk_" + ascending());
  return {
    ascending: (id) => {
      if (!id)
        return create();
      return schema.make(id);
    },
    create
  };
}));

// node_modules/@opencode/schema/dist/location.js
var Ref = Struct({
  directory: AbsolutePath,
  workspaceID: optional3(WorkspaceID)
}).annotate({ identifier: "Location.Ref" });
var PublicRef = Struct(omit(Ref.fields, ["workspaceID"])).annotate({
  identifier: "Location.PublicRef"
});

class Info extends Class3("Location.Info")({
  directory: AbsolutePath,
  workspaceID: optional3(WorkspaceID),
  project: Struct({
    id: ProjectID,
    directory: AbsolutePath,
    canonical: AbsolutePath
  })
}) {
}
var PublicInfo = Struct(omit(Info.fields, ["workspaceID"])).annotate({
  identifier: "Location.PublicInfo"
});

// node_modules/@opencode/schema/dist/event.js
var ID = String5.check(isStartingWith("evt_")).pipe(brand("Event.ID"), annotate2({ identifier: "Event.ID" }), statics((schema) => ({ create: () => schema.make("evt_" + ascending()) })));
var Seq = Int.check(isGreaterThanOrEqualTo3(0)).pipe(brand("Event.Seq"), annotate2({ identifier: "Event.Seq" }));
var Version = Int.check(isGreaterThanOrEqualTo3(1)).pipe(brand("Event.Version"), annotate2({ identifier: "Event.Version" }));
var DurableEnvelope = Struct({ aggregateID: String5, seq: Seq, version: Version });
function durable(input) {
  const data = Struct(input.schema);
  const durable = Struct({
    aggregateID: DurableEnvelope.fields.aggregateID,
    seq: DurableEnvelope.fields.seq,
    version: Literal2(input.durable.version).pipe(decodeTo2(toType2(Version), transform2({
      decode: () => Version.make(input.durable.version),
      encode: () => input.durable.version
    })))
  });
  return Struct({
    id: ID,
    created: Finite,
    metadata: optional3(Record(String5, Unknown2)),
    type: Literal2(input.type),
    durable,
    location: optional3(Ref),
    data
  }).annotate({ identifier: input.identifier ?? input.type }).pipe(statics(() => ({
    type: input.type,
    durability: "durable",
    durable: input.durable,
    data
  })));
}
function ephemeral(input) {
  const data = Struct(input.schema);
  return Struct({
    id: ID,
    created: Finite,
    metadata: optional3(Record(String5, Unknown2)),
    type: Literal2(input.type),
    location: optional3(Ref),
    data
  }).annotate({ identifier: input.identifier ?? input.type }).pipe(statics(() => ({
    type: input.type,
    durability: "ephemeral",
    durable: undefined,
    data
  })));
}
function inventory(...definitions) {
  return Object.freeze(definitions);
}
// node_modules/@opencode/schema/dist/integration-id.js
var IntegrationID = String5.pipe(brand("Integration.ID"), annotate2({ identifier: "Integration.ID" }));
var IntegrationMethodID = String5.pipe(brand("Integration.MethodID"), annotate2({ identifier: "Integration.MethodID" }));

// node_modules/@opencode/schema/dist/credential.js
var ID2 = String5.pipe(brand("Credential.ID"), annotate2({ identifier: "Credential.ID" }), statics((schema) => ({ create: () => schema.make("cred_" + ascending()) })));
var Updated = ephemeral({
  type: "credential.updated",
  schema: { integrationID: IntegrationID, credentialID: ID2 }
});
var Switched = ephemeral({
  type: "credential.switched",
  schema: { integrationID: IntegrationID, credentialID: NullOr(ID2) }
});
var Event = {
  Updated,
  Switched,
  Definitions: inventory(Updated, Switched)
};
var OAuth = Struct({
  type: Literal2("oauth"),
  methodID: IntegrationMethodID,
  refresh: String5,
  access: String5,
  expires: NonNegativeInt,
  metadata: optional3(Record(String5, Unknown2))
}).annotate({ identifier: "Credential.OAuth" });
var Key = Struct({
  type: Literal2("key"),
  key: String5,
  metadata: optional3(Record(String5, Unknown2))
}).annotate({ identifier: "Credential.Key" });
var External = Struct({
  type: Literal2("external"),
  methodID: IntegrationMethodID,
  metadata: optional3(Record(String5, Unknown2))
}).annotate({ identifier: "Credential.External" });
var Value = Union2([OAuth, Key, External]).pipe(toTaggedUnion("type")).annotate({ identifier: "Credential.Value" });
var Entry = Struct({
  id: ID2,
  integrationID: IntegrationID,
  label: String5,
  active: Boolean3,
  value: Value
}).annotate({ identifier: "Credential.Entry" });
var CreateInput = Struct({
  id: optional3(ID2),
  integrationID: IntegrationID,
  label: optional3(String5),
  value: Value,
  activate: optional3(Boolean3)
}).annotate({ identifier: "Credential.CreateInput" });

// node_modules/@opencode/schema/dist/connection.js
var Status = Struct({
  status: Literals(["needs_auth"]),
  message: String5,
  url: optional3(String5)
}).annotate({ identifier: "Connection.Status" });
var CredentialInfo = Struct({
  type: Literal2("credential"),
  id: ID2,
  label: String5,
  method: Literals(["key", "oauth", "external"]),
  status: optional3(Status),
  experimental: optional3(Struct({
    identity: optional3(String5).annotate({
      description: "Experimental: may change without compatibility guarantees. The identity this sign-in belongs to, shared by every provider and MCP server that uses it, so removing it signs all of them out."
    })
  }))
}).annotate({ identifier: "Connection.CredentialInfo" });
var EnvInfo = Struct({
  type: Literal2("env"),
  name: String5,
  status: optional3(Status)
}).annotate({ identifier: "Connection.EnvInfo" });
var Info2 = Union2([CredentialInfo, EnvInfo]).pipe(toTaggedUnion("type")).annotate({ identifier: "Connection.Info" });
// node_modules/@opencode/schema/dist/form.js
var IDSchema = String5.check(isStartingWith("frm_")).pipe(brand("Form.ID"), annotate2({ identifier: "Form.ID" }));
var ID3 = IDSchema.pipe(statics((schema) => ({ create: (id) => schema.make(id ?? "frm_" + ascending()) })));
var Metadata = Record(String5, Unknown2).annotate({ identifier: "Form.Metadata" });
var Option = Struct({
  value: String5,
  label: String5,
  description: String5.pipe(optional3)
}).annotate({ identifier: "Form.Option" });
var When = Struct({
  key: String5,
  op: Literals(["eq", "neq"]),
  value: Union2([String5, Number5, Boolean3])
}).annotate({ identifier: "Form.When" });
var FieldBase = {
  key: String5,
  title: String5.pipe(optional3),
  description: String5.pipe(optional3),
  required: Boolean3.pipe(optional3),
  hidden: Boolean3.pipe(optional3).annotate({
    description: "Skip the interactive authentication prompt and use the default unless an answer is supplied"
  }),
  when: ArraySchema(When).pipe(optional3)
};
var StringField = Struct({
  ...FieldBase,
  type: Literal2("string"),
  format: Literals(["email", "uri", "date", "date-time"]).pipe(optional3),
  minLength: NonNegativeInt.pipe(optional3),
  maxLength: NonNegativeInt.pipe(optional3),
  pattern: String5.pipe(optional3),
  placeholder: String5.pipe(optional3),
  default: String5.pipe(optional3),
  options: ArraySchema(Option).pipe(optional3),
  custom: Boolean3.pipe(optional3)
}).annotate({ identifier: "Form.StringField" });
var NumberField = Struct({
  ...FieldBase,
  type: Literal2("number"),
  minimum: Number5.pipe(optional3),
  maximum: Number5.pipe(optional3),
  default: Number5.pipe(optional3)
}).annotate({ identifier: "Form.NumberField" });
var IntegerField = Struct({
  ...FieldBase,
  type: Literal2("integer"),
  minimum: Number5.pipe(optional3),
  maximum: Number5.pipe(optional3),
  default: Number5.pipe(optional3)
}).annotate({ identifier: "Form.IntegerField" });
var BooleanField = Struct({
  ...FieldBase,
  type: Literal2("boolean"),
  default: Boolean3.pipe(optional3)
}).annotate({ identifier: "Form.BooleanField" });
var MultiselectField = Struct({
  ...FieldBase,
  type: Literal2("multiselect"),
  options: ArraySchema(Option),
  minItems: NonNegativeInt.pipe(optional3),
  maxItems: NonNegativeInt.pipe(optional3),
  custom: Boolean3.pipe(optional3),
  default: ArraySchema(String5).pipe(optional3)
}).annotate({ identifier: "Form.MultiselectField" });
var ExternalField = Struct({
  key: String5,
  type: Literal2("external"),
  url: String5,
  title: String5.pipe(optional3),
  description: String5.pipe(optional3)
}).annotate({ identifier: "Form.ExternalField" });
var Field = Union2([
  StringField,
  NumberField,
  IntegerField,
  BooleanField,
  MultiselectField,
  ExternalField
]).pipe(toTaggedUnion("type"), annotate2({ identifier: "Form.Field" }));
var Fields = NonEmptyArray(Field).annotate({ identifier: "Form.Fields" });
var InfoBase = {
  id: ID3,
  sessionID: String5,
  title: String5,
  metadata: Metadata.pipe(optional3)
};
var Info3 = Struct({
  ...InfoBase,
  fields: Fields
}).annotate({ identifier: "Form.Info" });
var Value2 = Union2([String5, Number5, Boolean3, ArraySchema(String5)]).annotate({
  identifier: "Form.Value"
});
var Answer = Record(String5, Value2).annotate({ identifier: "Form.Answer" });
var State = Union2([
  Struct({ status: Literal2("pending") }),
  Struct({ status: Literal2("answered"), answer: Answer }),
  Struct({ status: Literal2("cancelled"), message: String5.pipe(optional3) })
]).pipe(toTaggedUnion("status")).annotate({ identifier: "Form.State" });
var Detail = Struct({
  ...Info3.fields,
  state: State
}).annotate({ identifier: "Form.Detail" });
var Reply = Struct({
  answer: Answer
}).annotate({ identifier: "Form.Reply" });
var Created = ephemeral({ type: "form.created", schema: { form: Info3 } });
var Replied = ephemeral({ type: "form.replied", schema: { id: ID3, sessionID: String5, answer: Answer } });
var Cancelled = ephemeral({ type: "form.cancelled", schema: { id: ID3, sessionID: String5 } });
var Event2 = { Created, Replied, Cancelled, Definitions: inventory(Created, Replied, Cancelled) };

// node_modules/@opencode/schema/dist/integration.js
var ID4 = IntegrationID;
var MethodID = IntegrationMethodID;
var OAuthMethod = Struct({
  id: MethodID,
  type: Literal2("oauth"),
  label: String5,
  form: optional3(Fields)
}).annotate({ identifier: "Integration.OAuthMethod" });
var CommandMethod = Struct({
  id: MethodID,
  type: Literal2("command"),
  label: String5,
  command: ArraySchema(String5)
}).annotate({ identifier: "Integration.CommandMethod" });
var KeyMethod = Struct({
  type: Literal2("key"),
  label: optional3(String5),
  form: optional3(Fields)
}).annotate({ identifier: "Integration.KeyMethod" });
var ExternalMethod = Struct({
  id: MethodID,
  type: Literal2("external"),
  label: String5,
  form: optional3(Fields)
}).annotate({ identifier: "Integration.ExternalMethod" });
var EnvMethod = Struct({
  type: Literal2("env"),
  names: ArraySchema(String5)
}).annotate({ identifier: "Integration.EnvMethod" });
var Method = Union2([OAuthMethod, CommandMethod, KeyMethod, ExternalMethod, EnvMethod]).pipe(toTaggedUnion("type")).annotate({ identifier: "Integration.Method" });
var Updated2 = ephemeral({
  type: "integration.updated",
  schema: {}
});
var Event3 = { Updated: Updated2, Definitions: inventory(Updated2) };
var Ref2 = Struct({
  id: ID4,
  name: String5,
  metadata: optional3(Record(String5, Any2))
}).annotate({ identifier: "Integration.Ref" });
var Info4 = Struct({
  id: ID4,
  name: String5,
  metadata: optional3(Record(String5, Any2)),
  methods: ArraySchema(Method),
  connections: ArraySchema(Info2)
}).annotate({ identifier: "Integration.Info" });
var AttemptID = String5.pipe(brand("Integration.AttemptID"), annotate2({ identifier: "Integration.AttemptID" }), statics((schema) => ({ create: () => schema.make("con_" + ascending()) })));
var AttemptTime = Struct({
  created: Number5,
  expires: Number5
});

class Attempt extends Class3("Integration.Attempt")({
  attemptID: AttemptID,
  url: String5,
  instructions: String5,
  mode: Literals(["auto", "code"]),
  paste: optionalKey2(Literal2(true)),
  time: AttemptTime
}) {
}
var AttemptStatus = Union2([
  Struct({ status: Literal2("pending"), time: AttemptTime }),
  Struct({ status: Literal2("complete"), time: AttemptTime }),
  Struct({ status: Literal2("failed"), message: String5, time: AttemptTime }),
  Struct({ status: Literal2("expired"), time: AttemptTime })
]).pipe(toTaggedUnion("status")).annotate({ identifier: "Integration.AttemptStatus" });
var CommandAttempt = Struct({
  attemptID: AttemptID,
  time: AttemptTime
}).annotate({ identifier: "Integration.CommandAttempt" });
var CommandAttemptStatus = Union2([
  Struct({ status: Literal2("pending"), message: optional3(String5), time: AttemptTime }),
  Struct({ status: Literal2("complete"), time: AttemptTime }),
  Struct({ status: Literal2("failed"), message: String5, time: AttemptTime }),
  Struct({ status: Literal2("expired"), time: AttemptTime })
]).pipe(toTaggedUnion("status")).annotate({ identifier: "Integration.CommandAttemptStatus" });

// node_modules/@opencode/schema/dist/model-compatibility.js
var ReasoningField = Union2([
  Literals(["reasoning", "reasoning_content", "reasoning_text"]),
  String5
]).annotate({ identifier: "Model.ReasoningField" });
var MaxTokensField = Literals(["max_completion_tokens", "max_tokens"]).annotate({
  identifier: "Model.MaxTokensField"
});
var MediaInput = Literals(["assets", "state", "root"]).annotate({
  identifier: "Model.MediaInput"
});
var CacheFormat = Literals(["anthropic", "alibaba"]).annotate({ identifier: "Model.CacheFormat" });
var Compatibility = Struct({
  reasoningField: ReasoningField.pipe(optional3),
  requireReasoning: Boolean3.pipe(optional3),
  maxTokensField: MaxTokensField.pipe(optional3),
  requireFinishReason: Boolean3.pipe(optional3),
  requireAssistantAfterTool: Boolean3.pipe(optional3),
  supportsPromptCacheKey: Boolean3.pipe(optional3),
  streamUsage: Boolean3.pipe(optional3),
  cacheFormat: CacheFormat.pipe(optional3),
  requireSignature: Boolean3.pipe(optional3),
  supportsThinkingBlockBinding: Boolean3.pipe(optional3),
  supportsEffortUpdates: Boolean3.pipe(optional3),
  supportsSystemUpdates: Boolean3.pipe(optional3),
  mediaInput: MediaInput.pipe(optional3)
}).annotate({ identifier: "Model.Compatibility" });
var ProviderCompatibility = Struct(omit(Compatibility.fields, ["supportsThinkingBlockBinding", "supportsEffortUpdates", "supportsSystemUpdates"])).annotate({ identifier: "Provider.Compatibility" });

// node_modules/@opencode/schema/dist/provider.js
var ID5 = String5.pipe(brand("Provider.ID"), annotate2({ identifier: "Provider.ID" }), statics((schema) => ({
  opencode: schema.make("opencode"),
  anthropic: schema.make("anthropic"),
  openai: schema.make("openai"),
  google: schema.make("google"),
  googleVertex: schema.make("google-vertex"),
  githubCopilot: schema.make("github-copilot"),
  claudeAgent: schema.make("claude-agent"),
  amazonBedrock: schema.make("amazon-bedrock"),
  azure: schema.make("azure"),
  openrouter: schema.make("openrouter"),
  mistral: schema.make("mistral"),
  gitlab: schema.make("gitlab")
})));
var Updated3 = ephemeral({ type: "provider.updated", schema: {} });
var Event4 = { Updated: Updated3, Definitions: inventory(Updated3) };
var Package = String5;
var Activation = Literals(["auto", "enabled", "disabled"]);
var Compaction = Union2([
  Struct({ type: Literal2("summary") }),
  Struct({ type: Literal2("native") })
]).pipe(toTaggedUnion("type")).annotate({ identifier: "Provider.Compaction" });
var Transport = Literals(["http", "websocket"]).annotate({ identifier: "Provider.Transport" });
var CacheTTL = TemplateLiteral2([Number5, Literals(["ms", "s", "m", "h", "d"])]).check(isPattern2(/^\d+(ms|s|m|h|d)$/)).annotate({ identifier: "Provider.CacheTTL" });
var CacheWarming = Union2([
  Boolean3,
  Struct({
    interval: Union2([Literal2("auto"), String5]).pipe(optional3).annotate({ description: `Duration such as "4 minutes", or "auto" (default) for 90% of the model's cache.ttl` }),
    duration: String5.pipe(optional3).annotate({ description: 'Duration such as "30 minutes"' })
  })
]).annotate({ identifier: "Provider.CacheWarming" });
var Cache = Struct({
  ttl: CacheTTL.pipe(optional3),
  warming: CacheWarming.pipe(optional3)
}).annotate({ identifier: "Provider.Cache" });
var Encoding2 = Literals(["zstd", "gzip", "none"]).annotate({ identifier: "Provider.Encoding" });
var Timeout = Union2([Finite, Literal2(false)]).pipe(optional3);
var Tls = Struct({
  cert: String5.annotate({ description: "PEM client certificate, usually `{file:/path/to/client.pem}`" }),
  key: String5.annotate({ description: "PEM private key, usually `{file:/path/to/client.key}`" }),
  passphrase: String5.pipe(optional3).annotate({ description: "Passphrase for an encrypted private key" })
}).annotate({ identifier: "Provider.Tls" });
var Settings = StructWithRest(Struct({
  timeout: Timeout,
  headerTimeout: Timeout,
  chunkTimeout: Timeout,
  compaction: Compaction.pipe(optional3),
  cache: Cache.pipe(optional3),
  transport: Transport.pipe(optional3),
  encoding: Encoding2.pipe(optional3),
  tls: Tls.pipe(optional3)
}), [Record(String5, Any2)]).annotate({ identifier: "Provider.Settings" });
var Overlays = {
  settings: Settings.pipe(optional3),
  headers: Record(String5, String5).pipe(optional3),
  body: Record(String5, Any2).pipe(optional3)
};
var Request = Struct({
  settings: Settings.pipe(withConstructorDefault2(succeed5({}))),
  headers: Record(String5, String5),
  body: Record(String5, Any2)
}).annotate({ identifier: "Provider.Request" });
var Info5 = Struct({
  id: ID5,
  canonical: ID5.pipe(optional3),
  integrationID: ID4.pipe(optional3),
  name: String5,
  activation: Activation,
  package: Package,
  compatibility: ProviderCompatibility.pipe(optional3),
  ...Overlays,
  experimental: Struct({
    identity: String5.pipe(optional3).annotate({
      description: "Experimental: may change without compatibility guarantees. The configured identity whose token this provider sends, independent of integrationID."
    })
  }).pipe(optional3)
}).annotate({ identifier: "Provider.Info" }).pipe(statics(() => ({
  empty: (id) => ({ id, name: id, activation: "auto", package: "" })
})));
// node_modules/@opencode/schema/dist/money.js
var USD = Finite.pipe(brand("Money.USD"), annotate2({ identifier: "Money.USD" }), statics((schema) => ({ zero: schema.make(0) })));
var USDPerMillionTokens = Finite.pipe(brand("Money.USDPerMillionTokens"), annotate2({ identifier: "Money.USDPerMillionTokens" }), statics((schema) => ({ zero: schema.make(0) })));
// node_modules/@opencode/schema/dist/tool.js
var field = optionalKey2(String5);
var Freeform = Union2([
  Struct({ type: Literal2("text"), field }),
  Struct({ type: Literal2("regex"), pattern: String5, field }),
  Struct({ type: Literal2("lark"), grammar: String5, field })
]).annotate({ identifier: "Tool.Freeform" });
var FreeformFormat = Literals(Freeform.members.map((member) => member.fields.type.literal)).annotate({
  identifier: "Tool.FreeformFormat"
});
var CallID = String5.pipe(brand("Tool.CallID"));

class RegistrationError extends TaggedError3()("Tool.RegistrationError", {
  name: String5,
  message: String5
}) {
}

class Error4 extends TaggedError3()("Tool.Error", {
  message: String5,
  error: optional2(Defect()),
  metadata: optional2(Record(String5, Unknown2))
}) {
}
var TextContent = Struct({
  type: Literal2("text"),
  text: String5
}).annotate({ identifier: "Tool.TextContent" });
var FileContent = Struct({
  type: Literal2("file"),
  uri: String5,
  mime: String5,
  name: optional2(String5)
}).annotate({ identifier: "Tool.FileContent" });
var Content = Union2([TextContent, FileContent]).pipe(toTaggedUnion("type")).annotate({ identifier: "Tool.Content" });
var IdempotentKey = Symbol.for("@opencode/Tool/idempotent");
var DurableKey = Symbol.for("@opencode/Tool/durable");

// node_modules/@opencode/schema/dist/model.js
var ID6 = String5.pipe(brand("Model.ID"));
var Updated4 = ephemeral({ type: "model.updated", schema: {} });
var Event5 = { Updated: Updated4, Definitions: inventory(Updated4) };
var VariantID = String5.pipe(brand("Model.VariantID"));
var Ref3 = Struct({
  id: ID6,
  providerID: ID5,
  variant: VariantID.pipe(optional3)
}).annotate({ identifier: "Model.Ref" }).pipe(statics((schema) => ({
  parse: (input) => {
    const providerEnd = input.indexOf("/");
    if (providerEnd <= 0)
      throw new Error(`Invalid model reference: ${input}`);
    const providerID = input.slice(0, providerEnd);
    const variantStart = input.indexOf("#", providerEnd + 1);
    const id = input.slice(providerEnd + 1, variantStart === -1 ? undefined : variantStart);
    const variant = variantStart === -1 ? undefined : input.slice(variantStart + 1);
    if (!id || providerID.includes("#") || variant !== undefined && (!variant || variant.includes("#")))
      throw new Error(`Invalid model reference: ${input}`);
    return schema.make({
      providerID: ID5.make(providerID),
      id: ID6.make(id),
      ...variant ? { variant: VariantID.make(variant) } : {}
    });
  }
})));
var Family = String5.pipe(brand("Model.Family"));
var Type = Union2([
  Literals(["chat", "decision", "image", "video", "realtime", "embedding", "transcription"]),
  String5
]).annotate({ identifier: "Model.Type" });
var Settings2 = StructWithRest(Struct(pick(Settings.schema.fields, ["compaction", "cache", "encoding"])), [Record(String5, Any2)]).annotate({ identifier: "Model.Settings" });
var VariantSettings = StructWithRest(Struct(omit(Settings2.schema.fields, ["cache"])), Settings2.records).annotate({ identifier: "Model.VariantSettings" });
var Overlays2 = {
  settings: Settings2.pipe(optional3),
  headers: Record(String5, String5).pipe(optional3),
  body: Record(String5, Any2).pipe(optional3)
};
var Capabilities = Struct({
  tools: Boolean3,
  freeform: ArraySchema(FreeformFormat).pipe(optional3),
  input: ArraySchema(String5),
  output: ArraySchema(String5),
  temperature: Boolean3.pipe(optional3)
}).annotate({ identifier: "Model.Capabilities" }).pipe(statics(() => ({
  default: () => ({ tools: true, input: ["text", "image"], output: ["text"] })
})));
var Cost = Struct({
  tier: Struct({
    type: tag("context"),
    size: Int
  }).pipe(optional3),
  input: USDPerMillionTokens,
  output: USDPerMillionTokens,
  cache: Struct({
    read: USDPerMillionTokens,
    write: USDPerMillionTokens
  })
}).annotate({ identifier: "Model.Cost" });
var Variant = Struct({
  id: VariantID,
  ...Overlays2,
  settings: VariantSettings.pipe(optional3)
}).annotate({ identifier: "Model.Variant" });
var Speed = Struct({
  base: ID6,
  id: String5,
  faster: Boolean3
}).annotate({ identifier: "Model.Speed" });
var Promotion = Struct({
  factor: Finite,
  until: String5
}).annotate({ identifier: "Model.Promotion" });
var Info6 = Struct({
  id: ID6,
  modelID: ID6,
  providerID: ID5,
  canonical: ID5.pipe(optional3),
  type: Type.pipe(optional3),
  family: Family.pipe(optional3),
  name: String5,
  compatibility: Compatibility.pipe(optional3),
  package: Package.pipe(optional3),
  ...Overlays2,
  capabilities: Capabilities,
  variants: ArraySchema(Variant),
  experimental: Struct({ speed: Speed.pipe(optional3), promotion: Promotion.pipe(optional3) }).pipe(optional3),
  time: Struct({
    released: Finite
  }),
  cost: ArraySchema(Cost),
  status: Literals(["alpha", "beta", "deprecated", "active"]),
  enabled: Boolean3,
  limit: Struct({
    context: Int,
    input: Int.pipe(optional3),
    output: Int
  })
}).annotate({ identifier: "Model.Info" }).pipe(statics(() => ({
  default: (providerID, id) => ({
    id,
    modelID: id,
    providerID,
    name: id,
    capabilities: Capabilities.default(),
    variants: [],
    time: { released: 0 },
    cost: [],
    status: "active",
    enabled: true,
    limit: { context: 200000, output: 32000 }
  })
})));
// node_modules/@opencode/schema/dist/session-id.js
var SessionID = String5.check(isStartingWith("ses")).pipe(brand("SessionID"), annotate2({ identifier: "Session.ID" }), statics((schema) => ({
  create: () => schema.make("ses_" + descending())
})));

// node_modules/@opencode/schema/dist/permission.js
var ID7 = String5.check(isStartingWith("per")).pipe(brand("Permission.ID"), annotate2({ identifier: "Permission.ID" }), statics((schema) => ({ create: (id) => schema.make(id ?? "per_" + ascending()) })));
var Source = Union2([
  Struct({
    type: Literal2("tool"),
    messageID: String5,
    id: String5
  })
]).annotate({ identifier: "Permission.Source" });
var RequestFields = {
  sessionID: SessionID,
  action: String5,
  resources: ArraySchema(String5),
  save: ArraySchema(String5).pipe(optional3),
  metadata: Record(String5, Unknown2).pipe(optional3),
  source: Source.pipe(optional3),
  message: String5.pipe(optional3)
};
var Request2 = Struct({
  id: ID7,
  ...RequestFields
}).annotate({ identifier: "Permission.Request" });
var Reply2 = Literals(["once", "always", "reject"]).annotate({ identifier: "Permission.Reply" });
var Asked = ephemeral({ type: "permission.asked", schema: Request2.fields });
var Replied2 = ephemeral({
  type: "permission.replied",
  schema: {
    sessionID: SessionID,
    requestID: ID7,
    reply: Reply2
  }
});
var Event6 = { Asked, Replied: Replied2, Definitions: inventory(Asked, Replied2) };
var Effect = Literals(["allow", "deny", "ask"]).annotate({ identifier: "Permission.Effect" });
var Rule = Struct({
  action: String5,
  resource: String5,
  effect: Effect
}).annotate({ identifier: "Permission.Rule" });
var Ruleset = ArraySchema(Rule).annotate({ identifier: "Permission.Ruleset" });

// node_modules/@opencode/schema/dist/agent.js
var Updated5 = ephemeral({ type: "agent.updated", schema: {} });
var ID8 = String5.pipe(brand("Agent.ID"), annotate2({ identifier: "Agent.ID" }));
var Name = String5.pipe(brand("Agent.Name"));
var Color = String5.annotate({ identifier: "Agent.Color" });
var Info7 = Struct({
  id: ID8,
  name: Name,
  model: Ref3.pipe(optional3),
  request: Request,
  system: String5.pipe(optional3),
  instructions: Union2([String5, Struct({ selected: String5, unselected: String5 })]).pipe(optional3),
  description: String5.pipe(optional3),
  mode: Literals(["subagent", "primary", "all"]),
  hidden: Boolean3,
  color: Color.pipe(optional3),
  steps: PositiveInt.pipe(optional3),
  permissions: Ruleset
}).annotate({ identifier: "Agent.Info" }).pipe(statics(() => ({
  default: (id) => ({
    id,
    name: Name.make(id),
    request: { settings: {}, headers: {}, body: {} },
    mode: "primary",
    hidden: false,
    permissions: [
      { action: "*", resource: "*", effect: "allow" },
      { action: "read", resource: "*.env", effect: "ask" },
      { action: "read", resource: "*.env.*", effect: "ask" },
      { action: "read", resource: "*.env.example", effect: "allow" }
    ]
  })
})));
var Event7 = {
  Updated: Updated5,
  Definitions: inventory(Updated5)
};
// node_modules/@opencode/schema/dist/artifact.js
var ID9 = String5.check(isStartingWith("art_")).pipe(brand("Artifact.ID"), annotate2({ identifier: "Artifact.ID" }), statics((schema) => ({
  create: () => schema.make("art_" + ascending())
})));
var ProviderID = Trim.check(isNonEmpty()).pipe(brand("Artifact.ProviderID"), annotate2({ identifier: "Artifact.ProviderID" }));
var Capability = Literals([
  "static",
  "spa",
  "server-code",
  "sqlite",
  "kv",
  "blob",
  "cron",
  "durable-objects"
]).annotate({
  identifier: "Artifact.Capability"
});
var Visibility = Literals(["local", "private", "public"]).annotate({
  identifier: "Artifact.Visibility"
});
var Provider = Struct({
  id: ProviderID,
  name: String5,
  capabilities: ArraySchema(Capability),
  audiences: ArraySchema(Visibility),
  defaultAudience: Visibility,
  default: Boolean3
}).annotate({ identifier: "Artifact.Provider" });
var Binding = Struct({
  name: String5,
  kind: Literals(["sqlite", "kv", "blob"]),
  migrations: ArraySchema(String5).pipe(optional3)
}).annotate({ identifier: "Artifact.Binding" });
var Cron = Struct({
  schedule: String5,
  path: String5.pipe(optional3)
}).annotate({ identifier: "Artifact.Cron" });
var Manifest = Struct({
  assets: String5.pipe(optional3),
  spa: Boolean3,
  server: String5.pipe(optional3),
  bindings: ArraySchema(Binding),
  crons: ArraySchema(Cron)
}).annotate({ identifier: "Artifact.Manifest" });
var Time = Struct({
  created: Finite,
  updated: Finite
}).annotate({ identifier: "Artifact.Time" });
var Info8 = Struct({
  id: ID9,
  provider: ProviderID,
  sessionID: SessionID.pipe(optional3),
  title: String5,
  entry: String5,
  url: String5,
  visibility: Visibility.pipe(optional3),
  time: Time
}).annotate({ identifier: "Artifact.Info" });
var Content2 = Struct({
  info: Info8,
  files: Record(String5, String5),
  omitted: Record(String5, Finite),
  source: Literals(["live", "snapshot"])
}).annotate({ identifier: "Artifact.Content" });
var CreateInput2 = Struct({
  title: String5,
  files: Record(String5, String5),
  entry: String5.pipe(optional3),
  provider: ProviderID.pipe(optional3),
  visibility: Visibility.pipe(optional3),
  sessionID: SessionID.pipe(optional3)
}).annotate({ identifier: "Artifact.CreateInput" });
var UpdateInput = Struct({
  title: String5.pipe(optional3),
  files: Record(String5, String5),
  entry: String5.pipe(optional3),
  sessionID: SessionID.pipe(optional3)
}).annotate({ identifier: "Artifact.UpdateInput" });
var Updated6 = ephemeral({
  type: "artifact.updated",
  schema: {}
});
var Event8 = { Updated: Updated6, Definitions: inventory(Updated6) };
// node_modules/@opencode/schema/dist/command.js
var Updated7 = ephemeral({ type: "command.updated", schema: {} });
var Info9 = Struct({
  name: String5,
  description: String5.pipe(optional3)
}).annotate({ identifier: "Command.Info" });
var Event9 = {
  Updated: Updated7,
  Definitions: inventory(Updated7)
};
// node_modules/@opencode/schema/dist/mcp.js
class TimeoutConfig extends Class3("Mcp.TimeoutConfig")({
  startup: PositiveInt.pipe(optional3).annotate({
    description: "Maximum time in milliseconds to establish and initialize the MCP server."
  }),
  catalog: PositiveInt.pipe(optional3).annotate({
    description: "Maximum time in milliseconds to wait for MCP discovery requests such as tools/list and prompts/list."
  }),
  execution: PositiveInt.pipe(optional3).annotate({
    description: "Maximum time in milliseconds to wait for MCP tool and prompt execution."
  })
}) {
}
var Protocol = Literals(["legacy", "auto", "2026-07-28"]).annotate({
  identifier: "Mcp.Protocol",
  description: 'MCP protocol negotiation. "auto" (default) probes for the 2026-07-28 revision and falls back to legacy when the server does not support it. "legacy" opens with the initialize handshake and speaks protocol revisions up to 2025-11-25. "2026-07-28" requires that revision and fails otherwise.'
});

class LocalConfig extends Class3("Mcp.LocalConfig")({
  type: Literal2("local"),
  command: String5.pipe(ArraySchema),
  cwd: String5.pipe(optional3).annotate({
    description: "Working directory for the MCP server process. Relative paths resolve from the workspace directory."
  }),
  environment: Record(String5, String5).pipe(optional3),
  disabled: Boolean3.pipe(optional3),
  codemode: Boolean3.pipe(optional3).annotate({
    description: "Expose this server's tools through Code Mode. Defaults to true."
  }),
  timeout: TimeoutConfig.pipe(optional3),
  protocol: Protocol.pipe(optional3),
  pool: Boolean3.pipe(optional3).annotate({
    description: 'Share one connection to this server across every directory that configures it identically, instead of one per directory. Only connections that negotiate the 2026-07-28 revision are shared; an unset "protocol" becomes "auto", and "legacy" never shares. Defaults to false.'
  })
}) {
}

class OAuthConfig extends Class3("Mcp.OAuthConfig")({
  client_id: String5.pipe(optional3),
  client_secret: String5.pipe(optional3),
  scope: String5.pipe(optional3),
  callback_port: Int.check(isBetween({ minimum: 1, maximum: 65535 })).pipe(optional3),
  redirect_uri: String5.pipe(optional3),
  auth_server_metadata_url: String5.pipe(optional3).annotate({
    description: "URL of the OAuth or OpenID Connect authorization server metadata document. Set when the MCP server does not publish protected resource metadata that names its authorization server."
  })
}) {
}

class RemoteConfig extends Class3("Mcp.RemoteConfig")({
  type: Literal2("remote"),
  url: String5,
  headers: Record(String5, String5).pipe(optional3),
  oauth: Union2([OAuthConfig, Literal2(false)]).pipe(optional3),
  identity: String5.pipe(optional3).annotate({
    description: "ID of an entry in `identities` whose token is sent as `Authorization: Bearer <token>`, instead of the server's own OAuth. Requires the identities flag."
  }),
  disabled: Boolean3.pipe(optional3),
  codemode: Boolean3.pipe(optional3).annotate({
    description: "Expose this server's tools through Code Mode. Defaults to true."
  }),
  timeout: TimeoutConfig.pipe(optional3),
  protocol: Protocol.pipe(optional3),
  pool: Boolean3.pipe(optional3).annotate({
    description: 'Share one connection to this server across every directory that configures it identically, instead of one per directory. Only connections that negotiate the 2026-07-28 revision are shared; an unset "protocol" becomes "auto", and "legacy" never shares. Defaults to true.'
  })
}) {
}
var ServerConfig = Union2([LocalConfig, RemoteConfig]).pipe(toTaggedUnion("type"));
var Connected = Struct({ status: Literal2("connected") }).annotate({
  identifier: "Mcp.Status.Connected"
});
var Pending = Struct({ status: Literal2("pending") }).annotate({
  identifier: "Mcp.Status.Pending"
});
var Disabled = Struct({ status: Literal2("disabled") }).annotate({
  identifier: "Mcp.Status.Disabled"
});
var Failed = Struct({ status: Literal2("failed"), error: String5 }).annotate({
  identifier: "Mcp.Status.Failed"
});
var NeedsAuth = Struct({ status: Literal2("needs_auth"), error: String5 }).annotate({
  identifier: "Mcp.Status.NeedsAuth"
});
var Status2 = Union2([Connected, Pending, Disabled, Failed, NeedsAuth]).pipe(toTaggedUnion("status"));
var SubscriptionStatus = Union2([
  Struct({ status: Literal2("pending") }),
  Struct({ status: Literal2("active") }),
  Struct({ status: Literal2("ended"), reason: Literal2("unavailable") }),
  Struct({
    status: Literal2("ended"),
    reason: Literals(["terminated", "rejected"]),
    error: Struct({ code: Number5, message: String5 })
  })
]).annotate({ identifier: "Mcp.SubscriptionStatus" });
var Server = Struct({
  name: String5,
  status: Status2,
  title: optional3(String5),
  integrationID: optional3(IntegrationID)
}).annotate({ identifier: "Mcp.Server" });
var Resource = Struct({
  server: String5,
  name: String5,
  uri: String5,
  description: optional3(String5),
  mimeType: optional3(String5)
}).annotate({ identifier: "Mcp.Resource" });
var ResourceTemplate = Struct({
  server: String5,
  name: String5,
  uriTemplate: String5,
  description: optional3(String5),
  mimeType: optional3(String5)
}).annotate({ identifier: "Mcp.ResourceTemplate" });
var ResourceCatalog = Struct({
  resources: ArraySchema(Resource),
  templates: ArraySchema(ResourceTemplate)
}).annotate({ identifier: "Mcp.ResourceCatalog" });
var Meta = Record(String5, Json2);
var ResourceContentPart = Union2([
  Struct({
    type: Literal2("text"),
    uri: String5,
    text: String5,
    mimeType: optional3(String5),
    _meta: optional3(Meta)
  }),
  Struct({
    type: Literal2("blob"),
    uri: String5,
    blob: String5,
    mimeType: optional3(String5),
    _meta: optional3(Meta)
  })
]).pipe(toTaggedUnion("type"), annotate2({ identifier: "Mcp.ResourceContentPart" }));
var ResourceContent = Struct({
  server: String5,
  uri: String5,
  contents: ArraySchema(ResourceContentPart)
}).annotate({ identifier: "Mcp.ResourceContent" });
var AppCallResult = Struct({
  isError: Boolean3,
  content: ArraySchema(Meta),
  structuredContent: optional3(Json2),
  _meta: optional3(Meta)
}).annotate({ identifier: "Mcp.AppCallResult" });
// node_modules/@opencode/schema/dist/pty.js
var IDSchema2 = String5.check(isStartingWith("pty")).pipe(brand("PtyID"), annotate2({ identifier: "Pty.ID" }));
var ID10 = IDSchema2.pipe(statics((schema) => {
  const create = () => schema.make("pty_" + ascending());
  return {
    create,
    ascending: (id) => id === undefined ? create() : schema.make(id)
  };
}));
var Info10 = Struct({
  id: ID10,
  title: String5,
  command: String5,
  args: ArraySchema(String5),
  cwd: String5,
  status: Literals(["running", "exited"]),
  pid: NonNegativeInt,
  exitCode: optional3(NonNegativeInt)
}).annotate({ identifier: "Pty" });
var Created2 = ephemeral({ type: "pty.created", schema: { info: Info10 } });
var Updated8 = ephemeral({ type: "pty.updated", schema: { info: Info10 } });
var Exited = ephemeral({ type: "pty.exited", schema: { id: ID10, exitCode: NonNegativeInt } });
var Deleted = ephemeral({ type: "pty.deleted", schema: { id: ID10 } });
var Event10 = { Created: Created2, Updated: Updated8, Exited, Deleted, Definitions: inventory(Created2, Updated8, Exited, Deleted) };
var CreateInput3 = Struct({
  command: optional3(String5),
  args: optional3(ArraySchema(String5)),
  cwd: optional3(String5),
  title: optional3(String5),
  env: optional3(Record(String5, String5))
});
var UpdateInput2 = Struct({
  title: optional3(String5),
  size: optional3(Struct({
    rows: PositiveInt,
    cols: PositiveInt
  }))
});
// node_modules/@opencode/schema/dist/project.js
var ID11 = ProjectID;
var Vcs = String5.check(isPattern2(/^[a-z][a-z0-9._-]*$/u)).annotate({
  identifier: "Project.Vcs"
});
var Current = Struct({
  id: ID11,
  directory: AbsolutePath,
  canonical: AbsolutePath
}).annotate({ identifier: "Project.Current" });
var Icon = Struct({
  url: optional3(String5),
  override: optional3(String5),
  color: optional3(String5)
}).annotate({ identifier: "Project.Icon" });
var Commands = Struct({
  start: optional3(String5.annotate({ description: "Startup script to run when creating a new workspace (worktree)" }))
}).annotate({ identifier: "Project.Commands" });
var Time2 = Struct({
  created: NonNegativeInt,
  updated: NonNegativeInt,
  active: NonNegativeInt,
  archived: optional3(NonNegativeInt)
}).annotate({ identifier: "Project.Time" });
var Info11 = Struct({
  id: ID11,
  canonical: AbsolutePath,
  vcs: optional3(Vcs),
  name: optional3(String5),
  icon: optional3(Icon),
  commands: optional3(Commands),
  time: Time2,
  sandboxes: ArraySchema(String5)
}).annotate({ identifier: "Project" });
var UpdateInput3 = Struct({
  projectID: ID11,
  canonical: optional3(AbsolutePath),
  name: optional3(String5),
  icon: optional3(Icon),
  commands: optional3(Commands)
}).annotate({ identifier: "Project.UpdateInput" });
var Updated9 = ephemeral({ type: "project.updated", schema: Info11.fields });
var Event11 = { Updated: Updated9, Definitions: inventory(Updated9) };
// node_modules/@opencode/schema/dist/llm.js
var FinishReason = Literals(["stop", "length", "tool-calls", "content-filter", "error", "unknown"]);

// node_modules/@opencode/schema/dist/session-metadata.js
var SessionMetadata = Record(String5, Json2).annotate({
  identifier: "Session.Metadata"
});
// node_modules/@opencode/schema/dist/skill.js
var ID12 = String5.pipe(brand("Skill.ID"), annotate2({ identifier: "Skill.ID" }));
var Name2 = String5.pipe(brand("Skill.Name"), annotate2({ identifier: "Skill.Name" }));
var DirectorySource = Struct({
  type: tag("directory"),
  path: AbsolutePath
}).annotate({ identifier: "Skill.DirectorySource" });
var UrlSource = Struct({
  type: tag("url"),
  url: String5
}).annotate({ identifier: "Skill.UrlSource" });
var Info12 = Struct({
  id: ID12,
  name: Name2,
  description: String5.pipe(optional3),
  autoinvoke: Boolean3.pipe(optional3),
  path: AbsolutePath,
  content: String5.annotate({
    description: "The SKILL.md body. Empty for a skill whose body loads on demand, such as an MCP skill."
  })
}).annotate({ identifier: "Skill.Info" });
var Updated10 = ephemeral({ type: "skill.updated", schema: {} });
var Event12 = { Updated: Updated10, Definitions: inventory(Updated10) };
var EmbeddedSource = Struct({
  type: tag("embedded"),
  skill: suspend3(() => Info12)
}).annotate({ identifier: "Skill.EmbeddedSource" });
var Source2 = Object.assign(Union2([DirectorySource, UrlSource, EmbeddedSource]).pipe(toTaggedUnion("type"), annotate2({ identifier: "Skill.Source" })), {
  equals: (a, b) => {
    if (a.type !== b.type)
      return false;
    if (a.type === "directory" && b.type === "directory")
      return a.path === b.path;
    if (a.type === "url" && b.type === "url")
      return a.url === b.url;
    if (a.type === "embedded" && b.type === "embedded")
      return a.skill.id === b.skill.id;
    return false;
  },
  key: (source) => source.type === "directory" ? `directory:${source.path}` : source.type === "url" ? `url:${source.url}` : `embedded:${source.skill.id}`
});

// node_modules/@opencode/schema/dist/prompt.js
var PromptMention = Struct({
  start: Finite,
  end: Finite,
  text: String5
}).annotate({ identifier: "Prompt.Mention" });
var FileSource = Union2([
  Struct({ type: Literal2("inline") }),
  Struct({ type: Literal2("uri"), uri: String5 })
]).pipe(toTaggedUnion("type")).annotate({ identifier: "Prompt.FileSource" });
var Base64 = String5.check(makeFilter2((value) => value.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/u.test(value), isPattern2(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u).annotations)).annotate({ identifier: "Prompt.Base64" });
var FileAttachment = Struct({
  data: Base64,
  mime: String5,
  source: FileSource,
  name: String5.pipe(optional3),
  description: String5.pipe(optional3),
  mention: PromptMention.pipe(optional3)
}).annotate({ identifier: "Prompt.FileAttachment" }).pipe(statics((schema) => ({
  create: (input) => schema.make({
    data: input.data,
    mime: input.mime,
    source: input.source,
    name: input.name,
    description: input.description,
    mention: input.mention
  })
})));
var MediaRef = String5.check(isPattern2(/^media:[0-9a-f]{64}$/)).annotate({
  identifier: "Prompt.MediaRef"
});
var { data: _, ...fileAttachmentFields } = FileAttachment.fields;
var MediaFileAttachment = Struct({
  ...fileAttachmentFields,
  uri: MediaRef,
  bytes: Int.pipe(optional3),
  width: Int.pipe(optional3),
  height: Int.pipe(optional3)
}).annotate({ identifier: "Prompt.MediaFileAttachment" });
var Attachment = Union2([FileAttachment, MediaFileAttachment]).annotate({
  identifier: "Prompt.Attachment"
});
var AgentAttachment = Struct({
  name: String5,
  mention: PromptMention.pipe(optional3)
}).annotate({
  identifier: "Prompt.AgentAttachment",
  description: "An agent @-mentioned in the prompt, such as @explore, to suggest the model use it. Only the @name in text reaches the model; this records which agent it names and doesn't change the session's own agent."
});
var SkillAttachment = Struct({
  id: ID12,
  name: Name2,
  text: String5.pipe(optional3),
  mention: PromptMention.pipe(optional3)
}).annotate({ identifier: "Prompt.SkillAttachment" });
var Prompt = Struct({
  text: String5,
  files: ArraySchema(FileAttachment).pipe(optional3),
  agents: ArraySchema(AgentAttachment).pipe(optional3),
  skills: ArraySchema(SkillAttachment).pipe(optional3)
}).annotate({ identifier: "Prompt" }).pipe(statics((schema) => ({
  equivalence: toEquivalence2(schema),
  fromUserMessage: (input) => schema.make({
    text: input.text,
    ...input.files === undefined ? {} : { files: input.files },
    ...input.agents === undefined ? {} : { agents: input.agents },
    ...input.skills === undefined ? {} : { skills: input.skills }
  })
})));
// node_modules/@opencode/schema/dist/shell.js
var IDSchema3 = String5.check(isStartingWith("sh_")).pipe(brand("Shell.ID"), annotate2({ identifier: "Shell.ID" }));
var ID13 = IDSchema3.pipe(statics((schema) => {
  const create = () => schema.make("sh_" + ascending());
  return {
    create,
    ascending: (id) => id === undefined ? create() : schema.make(id)
  };
}));
var Status3 = Literals(["running", "exited", "timeout", "killed"]);
var Time3 = Struct({
  started: Finite.annotate({ description: "Start time in milliseconds since the Unix epoch" }),
  completed: optional3(Finite).annotate({
    description: "Completion time in milliseconds since the Unix epoch"
  })
});
var Metadata2 = Record(String5, Unknown2);
var Info13 = Struct({
  id: ID13,
  status: Status3,
  command: String5,
  cwd: String5,
  shell: String5,
  file: String5,
  pid: optional3(NonNegativeInt),
  exit: optional3(Finite),
  signal: optional3(String5),
  metadata: Metadata2,
  time: Time3
}).annotate({ identifier: "Shell.Info" });
var Created3 = ephemeral({ type: "shell.created", schema: { info: Info13 } });
var Exited2 = ephemeral({ type: "shell.exited", schema: { id: ID13, exit: optional3(Finite), status: Status3 } });
var Deleted2 = ephemeral({ type: "shell.deleted", schema: { id: ID13 } });
var Event13 = { Created: Created3, Exited: Exited2, Deleted: Deleted2, Definitions: inventory(Created3, Exited2, Deleted2) };
var CreateInput4 = Struct({
  command: String5,
  cwd: optional3(String5),
  timeout: optional3(NonNegativeInt),
  metadata: optional3(Metadata2)
});
var OutputInput = Struct({
  cursor: optional3(NonNegativeInt.annotateKey({
    description: "Byte offset to read from, such as the cursor of the previous page. Defaults to 0."
  })),
  limit: optional3(NonNegativeInt.annotateKey({ description: "Maximum number of bytes to return. Defaults to 65536." }))
});
var Output = Struct({
  output: String5,
  cursor: NonNegativeInt,
  size: NonNegativeInt,
  truncated: Boolean3
});
// node_modules/@opencode/schema/dist/session-error.js
var Error5 = Struct({
  type: String5,
  message: String5,
  status: Int.check(isBetween({ minimum: 100, maximum: 599 })).pipe(optional3),
  response: Struct({ body: String5 }).pipe(optional3),
  retryAfterMs: NonNegativeInt.pipe(optional3)
}).annotate({ identifier: "Session.StructuredError" });
// node_modules/@opencode/schema/dist/snapshot.js
var ID14 = String5.pipe(brand("Snapshot.ID"), annotate2({ identifier: "Snapshot.ID" }));
// node_modules/@opencode/schema/dist/token-usage.js
var Info14 = Struct({
  input: Finite,
  output: Finite,
  reasoning: Finite,
  cache: Struct({
    read: Finite,
    write: Finite
  })
}).annotate({ identifier: "TokenUsage.Info" });

// node_modules/@opencode/schema/dist/session-message.js
var ID15 = String5.check(isStartingWith("msg_")).pipe(brand("Session.Message.ID"), annotate2({ identifier: "Session.Message.ID" }), statics((schema) => ({
  create: () => schema.make("msg_" + ascending()),
  fromEvent: (eventID) => schema.make(eventID.replace(/^evt_/, "msg_"))
})));
var Base = {
  id: ID15,
  metadata: Record(String5, Unknown2).pipe(optional3),
  time: Struct({ created: DateTimeUtcFromMillis })
};
var Native = Record(String5, Unknown2).annotate({
  identifier: "Session.Message.Native"
});
var AgentSelected = Struct({
  ...Base,
  type: tag("agent-switched"),
  agent: ID8,
  previous: ID8.pipe(optional3)
}).annotate({ identifier: "Session.Message.AgentSelected" });
var ModelSelected = Struct({
  ...Base,
  type: tag("model-switched"),
  model: Ref3,
  previous: Ref3.pipe(optional3)
}).annotate({ identifier: "Session.Message.ModelSelected" });
var LocationSwitched = Struct({
  ...Base,
  type: tag("location-switched"),
  location: Ref,
  projectID: ID11.pipe(optional3),
  subpath: RelativePath.pipe(optional3),
  previous: Struct({
    location: Ref,
    projectID: ID11.pipe(optional3),
    subpath: RelativePath.pipe(optional3)
  }).pipe(optional3)
}).annotate({ identifier: "Session.Message.LocationSwitched" });
var User = Struct({
  ...Base,
  text: Prompt.fields.text,
  files: Prompt.fields.files,
  agents: Prompt.fields.agents,
  skills: Prompt.fields.skills,
  type: tag("user")
}).annotate({ identifier: "Session.Message.User" });
var MediaUser = Struct({
  ...User.fields,
  files: ArraySchema(Attachment).pipe(optional3)
}).annotate({ identifier: "Session.Message.MediaUser" });
var Synthetic = Struct({
  ...Base,
  text: String5,
  description: String5.pipe(optional3),
  type: tag("synthetic")
}).annotate({ identifier: "Session.Message.Synthetic" });
var System = Struct({
  ...Base,
  type: tag("system"),
  text: String5,
  description: String5.pipe(optional3)
}).annotate({ identifier: "Session.Message.System" });
var Skill = Struct({
  ...Base,
  type: tag("skill"),
  skill: ID12,
  name: Name2,
  text: String5
}).annotate({ identifier: "Session.Message.Skill" });
var Shell = Struct({
  ...Base,
  type: tag("shell"),
  shellID: ID13,
  command: String5,
  status: Status3,
  exit: Number5.pipe(optional3),
  output: Output.pipe(optional3),
  time: Struct({
    created: DateTimeUtcFromMillis,
    completed: DateTimeUtcFromMillis.pipe(optional3)
  })
}).annotate({ identifier: "Session.Message.Shell" });
var ToolStateStreaming = Struct({
  status: tag("streaming"),
  input: String5
}).annotate({ identifier: "Session.Message.ToolState.Streaming" });
var ToolStateRunning = Struct({
  status: tag("running"),
  input: Record(String5, Unknown2),
  metadata: Record(String5, Json2),
  data: Json2.pipe(optional3)
}).annotate({ identifier: "Session.Message.ToolState.Running" });
var ToolStateCompleted = Struct({
  status: tag("completed"),
  input: Record(String5, Unknown2),
  content: NonEmptyArray(Content),
  metadata: Record(String5, Json2).pipe(optional3)
}).annotate({ identifier: "Session.Message.ToolState.Completed" });
var ToolStateError = Struct({
  status: tag("error"),
  input: Record(String5, Unknown2),
  error: Error5,
  content: NonEmptyArray(Content).pipe(optional3),
  metadata: Record(String5, Json2).pipe(optional3)
}).annotate({ identifier: "Session.Message.ToolState.Error" });
var ToolState = Union2([ToolStateStreaming, ToolStateRunning, ToolStateCompleted, ToolStateError]).pipe(toTaggedUnion("status"));
var AssistantTool = Struct({
  type: tag("tool"),
  id: String5,
  name: String5,
  executed: Boolean3.pipe(optional3),
  native: Native.pipe(optional3),
  state: ToolState,
  time: Struct({
    created: DateTimeUtcFromMillis,
    ran: DateTimeUtcFromMillis.pipe(optional3),
    completed: DateTimeUtcFromMillis.pipe(optional3)
  })
}).annotate({ identifier: "Session.Message.Assistant.Tool" });
var AssistantText = Struct({
  type: tag("text"),
  text: String5,
  native: Native.pipe(optional3)
}).annotate({ identifier: "Session.Message.Assistant.Text" });
var AssistantReasoning = Struct({
  type: tag("reasoning"),
  text: String5,
  native: Native.pipe(optional3),
  time: Struct({
    created: DateTimeUtcFromMillis,
    completed: DateTimeUtcFromMillis.pipe(optional3)
  }).pipe(optional3)
}).annotate({ identifier: "Session.Message.Assistant.Reasoning" });
var AssistantContent = Union2([AssistantText, AssistantReasoning, AssistantTool]).pipe(toTaggedUnion("type"));
var AssistantContentEncoded = toEncoded2(AssistantContent).annotate({
  identifier: "Session.Message.AssistantContent.Encoded"
});
var AssistantRetry = Struct({
  attempt: PositiveInt,
  at: DateTimeUtcFromMillis,
  error: Error5
}).annotate({ identifier: "Session.Message.Assistant.Retry" });
var Assistant = Struct({
  ...Base,
  type: tag("assistant"),
  agent: ID8,
  model: Ref3,
  content: AssistantContent.pipe(ArraySchema),
  snapshot: Struct({
    start: ID14.pipe(optional3),
    end: ID14.pipe(optional3),
    files: ArraySchema(RelativePath).pipe(optional3)
  }).pipe(optional3),
  finish: FinishReason.pipe(optional3),
  rawFinish: String5.pipe(optional3),
  native: Native.pipe(optional3),
  cost: USD.pipe(optional3),
  tokens: Info14.pipe(optional3),
  error: Error5.pipe(optional3),
  retry: AssistantRetry.pipe(optional3),
  time: Struct({
    created: DateTimeUtcFromMillis,
    firstToken: DateTimeUtcFromMillis.pipe(optional3),
    streamed: DateTimeUtcFromMillis.pipe(optional3),
    completed: DateTimeUtcFromMillis.pipe(optional3)
  })
}).annotate({ identifier: "Session.Message.Assistant" });
var CompactionBase = { type: tag("compaction"), ...Base };
var CompactionUsage = {
  cost: USD.pipe(optional3),
  tokens: Info14.pipe(optional3)
};
var CompactionRunning = Struct({
  ...CompactionBase,
  status: tag("running"),
  reason: Literals(["auto", "manual"]),
  summary: String5
}).annotate({ identifier: "Session.Message.Compaction.Running" });
var CompactionCompleted = Struct({
  ...CompactionBase,
  status: tag("completed"),
  reason: Literals(["auto", "manual"]),
  model: Ref3.pipe(optional3),
  native: Native.pipe(optional3),
  summary: String5,
  ...CompactionUsage
}).annotate({ identifier: "Session.Message.Compaction.Completed" });
var CompactionFailed = Struct({
  ...CompactionBase,
  status: tag("failed"),
  reason: Literals(["auto", "manual"]),
  error: Error5,
  ...CompactionUsage
}).annotate({ identifier: "Session.Message.Compaction.Failed" });
var Compaction2 = Union2([CompactionRunning, CompactionCompleted, CompactionFailed]).pipe(toTaggedUnion("status"), annotate2({ identifier: "Session.Message.Compaction" }));
var Idle = Struct({
  ...Base,
  type: tag("idle"),
  outcome: Literals(["succeeded", "failed", "interrupted"]),
  error: Error5.pipe(optional3)
}).annotate({ identifier: "Session.Message.Idle" });
var Info15 = Union2([
  AgentSelected,
  ModelSelected,
  LocationSwitched,
  User,
  Synthetic,
  System,
  Skill,
  Shell,
  Assistant,
  Compaction2,
  Idle
]).annotate({ identifier: "Session.Message.Info" });
var MediaInfo = Union2([
  AgentSelected,
  ModelSelected,
  LocationSwitched,
  MediaUser,
  Synthetic,
  System,
  Skill,
  Shell,
  Assistant,
  Compaction2,
  Idle
]).annotate({ identifier: "Session.Message.MediaInfo" });
// node_modules/@opencode/schema/dist/file-diff.js
var Info16 = Struct({
  file: String5,
  patch: String5,
  additions: NonNegativeInt,
  deletions: NonNegativeInt,
  status: Literals(["added", "deleted", "modified"]),
  more: Literal2(true).pipe(optional3)
}).annotate({ identifier: "FileDiff.Info" });
var LegacyInfo = Struct({
  file: String5.pipe(optional3),
  patch: String5.pipe(optional3),
  additions: Finite,
  deletions: Finite,
  status: Literals(["added", "deleted", "modified"]).pipe(optional3)
}).annotate({ identifier: "FileDiff.LegacyInfo" });

// node_modules/@opencode/schema/dist/session-revert.js
var Revert = Struct({
  messageID: ID15,
  partID: String5.pipe(optional3),
  snapshot: ID14.pipe(optional3),
  files: ArraySchema(Info16).pipe(optional3)
}).annotate({ identifier: "Session.Revert" });
var FileDiffV1 = Struct({
  path: String5,
  status: Literals(["added", "modified", "deleted"]),
  additions: Finite,
  deletions: Finite,
  patch: String5
});
var RevertV1 = Struct({
  messageID: ID15,
  partID: String5.pipe(optional3),
  snapshot: String5.pipe(optional3),
  diff: String5.pipe(optional3),
  files: ArraySchema(FileDiffV1).pipe(optional3)
}).annotate({ identifier: "Session.RevertV1" });
var PersistedCurrent = Revert.pipe(decodeTo2(Struct({ source: tag("current"), revert: toType2(Revert) }), transform2({
  decode: (revert) => ({
    source: "current",
    revert
  }),
  encode: (value) => value.revert
})));
var PersistedLegacy = RevertV1.pipe(decodeTo2(Struct({ source: tag("legacy"), revert: toType2(RevertV1) }), transform2({
  decode: (revert) => ({
    source: "legacy",
    revert
  }),
  encode: (value) => value.revert
})));
var PersistedRevert = Union2([PersistedCurrent, PersistedLegacy]).pipe(toTaggedUnion("source"), decodeTo2(toType2(Revert), transform2({
  decode: (persisted) => {
    if (persisted.source === "current")
      return persisted.revert;
    return Revert.make({
      messageID: persisted.revert.messageID,
      partID: persisted.revert.partID,
      snapshot: persisted.revert.snapshot ? ID14.make(persisted.revert.snapshot) : undefined,
      files: persisted.revert.files?.map((file) => ({
        file: file.path,
        status: file.status,
        additions: file.additions,
        deletions: file.deletions,
        patch: file.patch
      }))
    });
  },
  encode: (revert) => ({
    source: "current",
    revert
  })
})), annotate2({ identifier: "Session.Revert.Persisted" }));
// node_modules/@opencode/schema/dist/instruction.js
var Key2 = String5.check(isPattern2(/^[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._/-]*$/u)).pipe(brand("Instruction.Key"), annotate2({ identifier: "Instruction.Key" }));
var Hash = String5.check(isPattern2(/^[a-f0-9]{64}$/u)).pipe(brand("Instruction.Hash"), annotate2({ identifier: "Instruction.Hash" }));
var Values = Record(Key2, Hash);
var Removed = Literal2("removed");
var removed = Removed.make("removed");
var Delta = Record(String5, Union2([Hash, Removed]));
// node_modules/@opencode/schema/dist/instruction-entry.js
var Key3 = String5.check(isPattern2(/^[a-z0-9][a-z0-9._-]*$/u)).annotate({
  identifier: "InstructionEntry.Key",
  description: "Instruction entry key (lowercase alphanumerics plus . _ -)"
});
var Info17 = Struct({
  key: Key3,
  value: Json2.annotate({ description: "JSON value attached to the session's instructions" })
}).annotate({ identifier: "InstructionEntry.Info" });
var Snapshot = ArraySchema(Struct({
  ...Info17.fields,
  removed: Boolean3
})).annotate({ identifier: "InstructionEntry.Snapshot" });
var MaxValueBytes = 256 * 1024;

class ValueTooLargeError extends TaggedError3()("InstructionEntryValueTooLargeError", {
  actualBytes: Int,
  maxBytes: Int,
  message: String5
}, { httpApiStatus: 413 }) {
}
// node_modules/@opencode/schema/dist/session-inbox.js
var Delivery = Literals(["steer", "queue"]).annotate({
  identifier: "Session.Inbox.Delivery",
  description: "steer delivers before the agent's next model call, even mid-work. queue waits until the agent finishes its current work, then delivers one queued item at a time. Sending defaults to steer."
});
var UserPayload = Struct({
  ...Prompt.fields,
  metadata: Record(String5, Unknown2).pipe(optional3)
}).annotate({ identifier: "Session.Inbox.UserPayload" });
var MediaUserPayload = Struct({
  ...UserPayload.fields,
  files: ArraySchema(Attachment).pipe(optional3)
}).annotate({ identifier: "Session.Inbox.MediaUserPayload" });
var SyntheticPayload = Struct({
  text: String5,
  description: String5.pipe(optional3),
  metadata: Record(String5, Unknown2).pipe(optional3)
}).annotate({ identifier: "Session.Inbox.SyntheticPayload" });
var CompactionPayload = Struct({}).annotate({ identifier: "Session.Inbox.CompactionPayload" });
var MovePayload = Struct({
  location: Ref,
  projectID: ID11,
  subpath: RelativePath.pipe(optional3)
}).annotate({ identifier: "Session.Inbox.MovePayload" });
var UserItem = Struct({ type: tag("user"), payload: UserPayload, delivery: Delivery });
var SyntheticItem = Struct({ type: tag("synthetic"), payload: SyntheticPayload, delivery: Delivery });
var CompactionItem = Struct({
  type: tag("compaction"),
  payload: CompactionPayload,
  delivery: Delivery
});
var MoveItem = Struct({ type: tag("move"), payload: MovePayload, delivery: Delivery });
var Item = Union2([UserItem, SyntheticItem, CompactionItem, MoveItem]).pipe(toTaggedUnion("type"), annotate2({ identifier: "Session.Inbox.Item" }));
var Enqueued = {
  id: ID15,
  sessionID: SessionID,
  time: Struct({ created: DateTimeUtcFromMillis })
};
var User2 = Struct({ ...Enqueued, ...UserItem.fields }).annotate({ identifier: "Session.Inbox.User" });
var MediaUser2 = Struct({ ...User2.fields, payload: MediaUserPayload }).annotate({
  identifier: "Session.Inbox.MediaUser"
});
var Synthetic2 = Struct({ ...Enqueued, ...SyntheticItem.fields }).annotate({
  identifier: "Session.Inbox.Synthetic"
});
var Compaction3 = Struct({ ...Enqueued, ...CompactionItem.fields }).annotate({
  identifier: "Session.Inbox.Compaction"
});
var Move = Struct({ ...Enqueued, ...MoveItem.fields }).annotate({ identifier: "Session.Inbox.Move" });
var Info18 = Union2([User2, Synthetic2, Compaction3, Move]).pipe(toTaggedUnion("type"), annotate2({ identifier: "Session.Inbox.Info" }));
var MediaInfo2 = Union2([MediaUser2, Synthetic2, Compaction3, Move]).pipe(toTaggedUnion("type"), annotate2({ identifier: "Session.Inbox.MediaInfo" }));
// node_modules/@opencode/schema/dist/session-fork.js
var Boundary = Union2([
  Struct({ type: Literal2("before"), messageID: ID15 }),
  Struct({ type: Literal2("through"), messageID: ID15 })
]).annotate({ identifier: "Session.ForkBoundary" });

// node_modules/@opencode/schema/dist/session-event.js
var Base2 = {
  sessionID: SessionID
};
var options = {
  durable: {
    aggregate: "sessionID",
    version: 1
  }
};
var Created4 = durable({
  type: "session.created",
  ...options,
  schema: {
    ...Base2,
    projectID: ID11,
    location: Ref,
    subpath: RelativePath.pipe(optional3),
    parentID: SessionID.pipe(optional3),
    slug: String5,
    title: String5.pipe(optional3),
    agent: ID8.pipe(optional3),
    model: Ref3.pipe(optional3),
    metadata: SessionMetadata.pipe(optional3),
    permissions: Ruleset.pipe(optional3),
    version: String5
  }
});
var AgentSelected2 = durable({
  type: "session.agent.selected",
  ...options,
  schema: {
    ...Base2,
    agent: ID8,
    previous: ID8.pipe(optional3)
  }
});
var ModelSelected2 = durable({
  type: "session.model.selected",
  ...options,
  schema: {
    ...Base2,
    model: Ref3,
    previous: Ref3.pipe(optional3)
  }
});
var Moved = durable({
  type: "session.moved",
  ...options,
  schema: {
    ...Base2,
    ...MovePayload.fields
  }
});
var Renamed = durable({
  type: "session.renamed",
  ...options,
  schema: {
    ...Base2,
    title: String5
  }
});
var MetadataUpdated = durable({
  type: "session.metadata.updated",
  ...options,
  schema: {
    ...Base2,
    metadata: SessionMetadata
  }
});
var Permissions = durable({
  type: "session.permissions",
  ...options,
  schema: {
    ...Base2,
    permissions: Ruleset
  }
});
var Viewed = durable({
  type: "session.viewed",
  ...options,
  schema: {
    ...Base2,
    idle: Finite
  }
});
var Archived = durable({
  type: "session.archived",
  ...options,
  schema: Base2
});
var Unarchived = durable({
  type: "session.unarchived",
  ...options,
  schema: Base2
});
var MessageContentUpdated = durable({
  type: "session.message.content.updated",
  ...options,
  schema: {
    ...Base2,
    messageID: ID15,
    content: ArraySchema(AssistantContentEncoded)
  }
});
var UsageRecorded = durable({
  type: "session.usage.recorded",
  ...options,
  schema: {
    ...Base2,
    source: Literals(["title", "compaction", "generate"]),
    cost: USD,
    tokens: Info14
  }
});
var UsageUpdated = ephemeral({
  type: "session.usage.updated",
  schema: {
    ...Base2,
    cost: USD,
    tokens: Info14
  }
});
var Deleted3 = durable({
  type: "session.deleted",
  durable: {
    aggregate: "sessionID",
    version: 2
  },
  schema: Base2
});
var Forked = durable({
  type: "session.forked",
  durable: {
    aggregate: "sessionID",
    version: 2
  },
  schema: {
    ...Base2,
    parentID: SessionID,
    boundary: Boundary,
    instructions: Values.pipe(optional3),
    instructionEntries: Snapshot.pipe(optional3)
  }
});
var InboxRef = {
  ...Base2,
  inboxID: ID15
};
var InboxDelivered = durable({
  type: "session.inbox.delivered",
  ...options,
  schema: InboxRef
});
var InboxEnqueued = durable({
  type: "session.inbox.enqueued",
  ...options,
  schema: {
    ...InboxRef,
    item: Item
  }
});
var InboxCancelled = durable({
  type: "session.inbox.cancelled",
  ...options,
  schema: InboxRef
});
var InboxDeliveryChanged = durable({
  type: "session.inbox.delivery.changed",
  ...options,
  schema: { ...InboxRef, delivery: Delivery }
});
var Execution;
(function(Execution) {
  Execution.Started = durable({ type: "session.execution.started", ...options, schema: Base2 });
  Execution.Succeeded = durable({ type: "session.execution.succeeded", ...options, schema: Base2 });
  Execution.Failed = durable({
    type: "session.execution.failed",
    ...options,
    schema: { ...Base2, error: Error5 }
  });
  Execution.Interrupted = durable({
    type: "session.execution.interrupted",
    ...options,
    schema: { ...Base2, reason: Literals(["user", "shutdown", "superseded", "inactivity"]) }
  });
})(Execution || (Execution = {}));
var InstructionsUpdated = durable({
  type: "session.instructions.updated",
  durable: {
    aggregate: "sessionID",
    version: 2
  },
  schema: {
    ...Base2,
    delta: Delta,
    text: String5.pipe(optional3)
  }
});
var Synthetic3 = durable({
  type: "session.synthetic",
  ...options,
  schema: {
    ...Base2,
    text: String5,
    description: String5.pipe(optional3),
    metadata: Record(String5, Unknown2).pipe(optional3)
  }
});
var Skill2;
(function(Skill) {
  Skill.Activated = durable({
    type: "session.skill.activated",
    ...options,
    schema: {
      ...Base2,
      id: ID12,
      name: Name2,
      text: String5
    }
  });
})(Skill2 || (Skill2 = {}));
var Shell2;
(function(Shell) {
  Shell.Started = durable({
    type: "session.shell.started",
    ...options,
    schema: {
      ...Base2,
      shell: Info13
    }
  });
  Shell.Ended = durable({
    type: "session.shell.ended",
    ...options,
    schema: {
      ...Base2,
      shell: Info13,
      output: Output
    }
  });
})(Shell2 || (Shell2 = {}));
var Step;
(function(Step) {
  Step.Started = durable({
    type: "session.step.started",
    ...options,
    schema: {
      ...Base2,
      assistantMessageID: ID15,
      agent: ID8,
      model: Ref3,
      snapshot: ID14.pipe(optional3),
      started: NonNegativeInt
    }
  });
  Step.FirstToken = durable({
    type: "session.step.first-token",
    ...options,
    schema: {
      ...Base2,
      assistantMessageID: ID15
    }
  });
  Step.Streamed = durable({
    type: "session.step.streamed",
    ...options,
    schema: {
      ...Base2,
      assistantMessageID: ID15
    }
  });
  Step.Ended = durable({
    type: "session.step.ended",
    ...options,
    schema: {
      ...Base2,
      assistantMessageID: ID15,
      finish: FinishReason,
      rawFinish: String5.pipe(optional3),
      native: Native.pipe(optional3),
      cost: USD,
      tokens: Info14,
      snapshot: ID14.pipe(optional3),
      files: ArraySchema(RelativePath).pipe(optional3)
    }
  });
  Step.Failed = durable({
    type: "session.step.failed",
    ...options,
    schema: {
      ...Base2,
      assistantMessageID: ID15,
      error: Error5,
      finish: Literals(["content-filter"]).pipe(optional3),
      rawFinish: String5.pipe(optional3),
      native: Native.pipe(optional3),
      cost: USD.pipe(optional3),
      tokens: Info14.pipe(optional3),
      snapshot: ID14.pipe(optional3),
      files: ArraySchema(RelativePath).pipe(optional3)
    }
  });
})(Step || (Step = {}));
var Text;
(function(Text) {
  Text.Started = durable({
    type: "session.text.started",
    ...options,
    schema: {
      ...Base2,
      assistantMessageID: ID15,
      ordinal: NonNegativeInt
    }
  });
  Text.Delta = ephemeral({
    type: "session.text.delta",
    schema: {
      ...Base2,
      assistantMessageID: ID15,
      ordinal: NonNegativeInt,
      delta: String5
    }
  });
  Text.Ended = durable({
    type: "session.text.ended",
    ...options,
    schema: {
      ...Base2,
      assistantMessageID: ID15,
      ordinal: NonNegativeInt,
      text: String5,
      native: Native.pipe(optional3)
    }
  });
})(Text || (Text = {}));
var Reasoning;
(function(Reasoning) {
  Reasoning.Started = durable({
    type: "session.reasoning.started",
    ...options,
    schema: {
      ...Base2,
      assistantMessageID: ID15,
      ordinal: NonNegativeInt,
      native: Native.pipe(optional3)
    }
  });
  Reasoning.Delta = ephemeral({
    type: "session.reasoning.delta",
    schema: {
      ...Base2,
      assistantMessageID: ID15,
      ordinal: NonNegativeInt,
      delta: String5
    }
  });
  Reasoning.Ended = durable({
    type: "session.reasoning.ended",
    ...options,
    schema: {
      ...Base2,
      assistantMessageID: ID15,
      ordinal: NonNegativeInt,
      text: String5,
      native: Native.pipe(optional3)
    }
  });
})(Reasoning || (Reasoning = {}));
var Tool;
(function(Tool) {
  const ToolBase = {
    ...Base2,
    assistantMessageID: ID15,
    id: String5
  };
  let Input;
  (function(Input) {
    Input.Started = durable({
      type: "session.tool.input.started",
      ...options,
      schema: {
        ...ToolBase,
        name: String5
      }
    });
    Input.Delta = ephemeral({
      type: "session.tool.input.delta",
      schema: {
        ...ToolBase,
        delta: String5
      }
    });
    Input.Ended = durable({
      type: "session.tool.input.ended",
      ...options,
      schema: {
        ...ToolBase,
        text: String5
      }
    });
  })(Input = Tool.Input || (Tool.Input = {}));
  Tool.Called = durable({
    type: "session.tool.called",
    ...options,
    schema: {
      ...ToolBase,
      input: Record(String5, Unknown2),
      executed: Boolean3,
      native: Native.pipe(optional3)
    }
  });
  Tool.Durable = durable({
    type: "session.tool.durable",
    ...options,
    schema: {
      ...ToolBase,
      data: Json2
    }
  });
  Tool.Progress = ephemeral({
    type: "session.tool.progress",
    schema: {
      ...ToolBase,
      metadata: Record(String5, Json2)
    }
  });
  Tool.Success = durable({
    type: "session.tool.success",
    durable: {
      aggregate: "sessionID",
      version: 2
    },
    schema: {
      ...ToolBase,
      content: NonEmptyArray(Content),
      metadata: Record(String5, Json2).pipe(optional3),
      executed: Boolean3,
      native: Native.pipe(optional3)
    }
  });
  Tool.Failed = durable({
    type: "session.tool.failed",
    durable: {
      aggregate: "sessionID",
      version: 2
    },
    schema: {
      ...ToolBase,
      error: Error5,
      content: NonEmptyArray(Content).pipe(optional3),
      metadata: Record(String5, Json2).pipe(optional3),
      executed: Boolean3,
      native: Native.pipe(optional3)
    }
  });
})(Tool || (Tool = {}));
var RetryScheduled = durable({
  type: "session.retry.scheduled",
  ...options,
  schema: {
    ...Base2,
    assistantMessageID: ID15,
    attempt: PositiveInt,
    at: NonNegativeInt,
    error: Error5
  }
});
var Compaction4;
(function(Compaction) {
  Compaction.Started = durable({
    type: "session.compaction.started",
    ...options,
    schema: {
      ...Base2,
      reason: Literals(["auto", "manual"]),
      inputID: ID15.pipe(optional3)
    }
  });
  Compaction.Delta = ephemeral({
    type: "session.compaction.delta",
    schema: {
      ...Base2,
      text: String5
    }
  });
  Compaction.Ended = durable({
    type: "session.compaction.ended",
    ...options,
    schema: {
      ...Base2,
      reason: Compaction.Started.data.fields.reason,
      model: CompactionCompleted.fields.model,
      native: CompactionCompleted.fields.native,
      text: String5,
      cost: CompactionCompleted.fields.cost,
      tokens: CompactionCompleted.fields.tokens
    }
  });
  Compaction.Failed = durable({
    type: "session.compaction.failed",
    ...options,
    schema: {
      ...Base2,
      reason: Compaction.Started.data.fields.reason,
      error: Error5,
      inputID: ID15.pipe(optional3),
      cost: CompactionFailed.fields.cost,
      tokens: CompactionFailed.fields.tokens
    }
  });
})(Compaction4 || (Compaction4 = {}));
var RevertEvent;
(function(RevertEvent) {
  RevertEvent.Staged = durable({
    type: "session.revert.staged",
    ...options,
    schema: { ...Base2, revert: Revert }
  });
  RevertEvent.Cleared = durable({ type: "session.revert.cleared", ...options, schema: Base2 });
  RevertEvent.Committed = durable({
    type: "session.revert.committed",
    ...options,
    schema: { ...Base2, to: ID15 }
  });
})(RevertEvent || (RevertEvent = {}));
var Definitions = inventory(Created4, AgentSelected2, ModelSelected2, Moved, Renamed, MetadataUpdated, Permissions, Viewed, Archived, Unarchived, UsageUpdated, Deleted3, Forked, InboxDelivered, InboxEnqueued, InboxCancelled, InboxDeliveryChanged, Execution.Started, Execution.Succeeded, Execution.Failed, Execution.Interrupted, InstructionsUpdated, Synthetic3, Skill2.Activated, Shell2.Started, Shell2.Ended, Step.Started, Step.FirstToken, Step.Streamed, Step.Ended, Step.Failed, Text.Started, Text.Delta, Text.Ended, Reasoning.Started, Reasoning.Delta, Reasoning.Ended, Tool.Input.Started, Tool.Input.Delta, Tool.Input.Ended, Tool.Called, Tool.Durable, Tool.Progress, Tool.Success, Tool.Failed, RetryScheduled, Compaction4.Started, Compaction4.Delta, Compaction4.Ended, Compaction4.Failed, RevertEvent.Staged, RevertEvent.Cleared, RevertEvent.Committed);
var DurableDefinitions = inventory(...Definitions.filter((definition) => definition.durability === "durable"), UsageRecorded, MessageContentUpdated);
var EphemeralDefinitions = inventory(...Definitions.filter((definition) => definition.durability === "ephemeral"));
var Durable = Union2(DurableDefinitions, { mode: "oneOf" }).annotate({ identifier: "Session.Event.Durable" }).pipe(toTaggedUnion("type"));
var All = Union2([Durable, ...EphemeralDefinitions], { mode: "oneOf" }).pipe(toTaggedUnion("type"));

// node_modules/@opencode/schema/dist/session.js
var ID16 = SessionID;
var Metadata3 = SessionMetadata;
var ForkBoundary = Boundary;
var Info19 = Struct({
  id: ID16,
  parentID: ID16.pipe(optional3),
  fork: Struct({
    sessionID: ID16,
    boundary: ForkBoundary
  }).pipe(optional3),
  projectID: ID11,
  agent: ID8.pipe(optional3),
  model: Ref3.pipe(optional3),
  cost: USD,
  tokens: Info14,
  outcome: Literals(["succeeded", "failed", "interrupted"]).pipe(optional3),
  time: Struct({
    created: DateTimeUtcFromMillis,
    updated: DateTimeUtcFromMillis,
    busy: DateTimeUtcFromMillis.pipe(optional3),
    idle: DateTimeUtcFromMillis.pipe(optional3),
    viewed: DateTimeUtcFromMillis.pipe(optional3),
    archived: DateTimeUtcFromMillis.pipe(optional3)
  }),
  title: String5.pipe(optional3),
  location: Ref,
  subpath: RelativePath.pipe(optional3),
  metadata: Metadata3.pipe(optional3),
  permissions: Ruleset.pipe(optional3),
  revert: Revert.pipe(optional3)
}).annotate({ identifier: "Session.Info" });
var ListAnchor = Struct({
  id: ID16,
  time: Finite,
  direction: Literals(["previous", "next"])
}).annotate({ identifier: "Session.ListAnchor" });
var ListFilterFields = {
  order: Literals(["asc", "desc"]).pipe(optional2).annotate({
    description: "Session order for the first page. Use desc for newest first or asc for oldest first."
  }),
  search: String5.pipe(optional2),
  parentID: Union2([
    ID16,
    Null2.pipe(encodeTo(Literal2("null"), {
      decode: transform(() => null),
      encode: transform(() => "null")
    }))
  ]).annotate({ description: "Filter by parent session. Use null to return only root sessions." }).pipe(optional2),
  archived: Literals(["true", "false"]).pipe(decodeTo2(Boolean3, {
    decode: transform((value) => value === "true"),
    encode: transform((value) => value ? "true" : "false")
  })).annotate({
    description: "Filter by archive state. Use true to return only archived sessions or false to exclude them. Omit to include both."
  }).pipe(optional2)
};
var ListFilter = Struct({
  ...ListFilterFields,
  directory: AbsolutePath.pipe(optional2),
  project: ID11.pipe(optional2),
  subpath: RelativePath.pipe(optional2)
}).annotate({ identifier: "Session.ListFilter" });
var ListCursorInput = Union2([
  Struct({ ...ListFilterFields, directory: AbsolutePath, anchor: ListAnchor }),
  Struct({
    ...ListFilterFields,
    project: ID11,
    subpath: RelativePath.pipe(optional2),
    anchor: ListAnchor
  }),
  Struct({ ...ListFilterFields, anchor: ListAnchor })
]);
var ListCursorJson = fromJsonString2(ListCursorInput);
var encodeListCursor = encodeSync(ListCursorJson);
var decodeListCursor = decodeUnknownEffect2(ListCursorJson);
var ListCursor = String5.pipe(brand("SessionsCursor"), annotate2({
  identifier: "SessionsCursor",
  description: "Opaque pagination cursor returned as cursor.previous or cursor.next in the previous response."
}), statics((schema) => {
  const make = make6(schema);
  return {
    make: (input) => make(encode2(encodeListCursor(input))),
    parse: (input) => suspend2(() => {
      const result = decodeString(input);
      return isFailure2(result) ? fail5("Invalid cursor") : decodeListCursor(result.success).pipe(mapError2(() => "Invalid cursor"));
    })
  };
}));

// node_modules/@opencode/schema/dist/persistent-pty.js
var Info20 = Struct({
  ...Info10.fields,
  sessionID: ID16,
  userTitle: NullOr(String5),
  foregroundProcess: NullOr(String5),
  size: Struct({ cols: PositiveInt, rows: PositiveInt }),
  output: Struct({ head: NonNegativeInt, tail: NonNegativeInt })
}).annotate({ identifier: "PersistentPty.Info" });
var Handoff = Struct({
  directory: String5,
  instanceID: String5,
  ticket: String5,
  expiresAt: Number5
}).annotate({ identifier: "PersistentPty.Handoff" });
var CreateInput5 = Struct({
  command: optional3(String5),
  args: ArraySchema(String5),
  cwd: optional3(String5),
  title: String5,
  env: Record(String5, String5),
  size: optional3(Struct({ cols: PositiveInt, rows: PositiveInt }))
}).annotate({ identifier: "PersistentPty.CreateInput" });
var UpdateInput4 = Struct({
  attachmentID: optional3(String5),
  size: optional3(Struct({ cols: PositiveInt, rows: PositiveInt })),
  title: optional3(NullOr(String5))
}).annotate({ identifier: "PersistentPty.UpdateInput" });
var Snapshot2 = Struct({
  info: Info20,
  text: String5,
  checkpoint: Uint8Array2,
  cursor: Struct({ x: NonNegativeInt, y: NonNegativeInt })
}).annotate({ identifier: "PersistentPty.Snapshot" });
var ReadLines = PositiveInt.check(isLessThanOrEqualTo3(65535)).annotate({
  identifier: "PersistentPty.ReadLines"
});
var ReadResult = Struct({
  ptyID: ID10,
  title: String5,
  cwd: String5,
  foregroundProcess: NullOr(String5),
  screen: Struct({
    text: String5,
    cols: PositiveInt,
    rows: PositiveInt,
    cursor: Snapshot2.fields.cursor
  })
}).annotate({ identifier: "PersistentPty.ReadResult" });
var Added = ephemeral({ type: "persistent-pty.added", schema: { sessionID: ID16, terminal: Info20 } });
var Removed2 = ephemeral({ type: "persistent-pty.removed", schema: { sessionID: ID16, ptyID: ID10 } });
var Updated11 = ephemeral({ type: "persistent-pty.updated", schema: { sessionID: ID16, terminal: Info20 } });
var Event14 = { Added, Removed: Removed2, Updated: Updated11, Definitions: inventory(Added, Removed2, Updated11) };
// node_modules/@opencode/schema/dist/reference.js
var Updated12 = ephemeral({ type: "reference.updated", schema: {} });
var Event15 = { Updated: Updated12, Definitions: inventory(Updated12) };
var LocalSource = Struct({
  type: Literal2("local"),
  path: AbsolutePath,
  description: String5.pipe(optional3),
  hidden: Boolean3.pipe(optional3)
}).annotate({ identifier: "Reference.LocalSource" });
var GitSource = Struct({
  type: Literal2("git"),
  repository: String5,
  branch: String5.pipe(optional3),
  description: String5.pipe(optional3),
  hidden: Boolean3.pipe(optional3)
}).annotate({ identifier: "Reference.GitSource" });
var Source3 = Union2([LocalSource, GitSource]).pipe(toTaggedUnion("type")).annotate({ identifier: "Reference.Source" });
var Info21 = Struct({
  name: String5,
  path: AbsolutePath,
  description: String5.pipe(optional3),
  hidden: Boolean3.pipe(optional3),
  source: Source3
}).annotate({ identifier: "Reference.Info" });
// node_modules/@opencode/schema/dist/rpc.js
function define2(definition) {
  const reserved = Object.values(definition.methods).flatMap((method) => Object.keys(method.errors ?? {})).find((name) => name.startsWith("rpc."));
  if (reserved)
    throw new Error(`RPC error names starting with "rpc." are reserved: ${reserved}`);
  return definition;
}
// node_modules/@opencode/schema/dist/vcs.js
var Branch = Struct({
  current: optional3(String5),
  default: optional3(String5)
}).annotate({ identifier: "Vcs.Branch" });
var Info22 = Struct({
  provider: optional3(String5),
  branch: Branch
}).annotate({ identifier: "Vcs.Info" });
var BranchList = ArraySchema(String5).annotate({ identifier: "Vcs.BranchList" });
var Base3 = Struct({
  name: String5,
  ref: String5,
  source: Literals(["reflog", "default"])
}).annotate({ identifier: "Vcs.Base" });
var Mode = Literals(["working", "branch", "committed"]).annotate({ identifier: "Vcs.Mode" });
var Untracked = Literals(["files", "folders"]).annotate({ identifier: "Vcs.Untracked" });
var FileStatus = Struct({
  file: String5,
  additions: NonNegativeInt,
  deletions: NonNegativeInt,
  status: Literals(["added", "deleted", "modified"])
}).annotate({ identifier: "Vcs.FileStatus" });
// node_modules/@opencode/schema/dist/websearch.js
var ID17 = String5.pipe(brand("WebSearch.ID"), annotate2({ identifier: "WebSearch.ID" }));
var Provider2 = Struct({
  id: ID17,
  name: String5
}).annotate({ identifier: "WebSearch.Provider" });
var Input = Struct({
  query: String5,
  providerID: ID17.pipe(optional3)
}).annotate({ identifier: "WebSearch.Input" });
var Result = Struct({
  url: String5,
  title: String5.pipe(optional3),
  content: String5.pipe(optional3),
  time: Struct({
    published: Finite.pipe(optional3).annotate({
      description: "Publication time in milliseconds since the Unix epoch"
    })
  })
}).annotate({ identifier: "WebSearch.Result" });

class Response extends Class3("WebSearch.Response")({
  providerID: ID17,
  results: ArraySchema(Result)
}) {
}
var Updated13 = ephemeral({
  type: "websearch.updated",
  schema: {}
});
var Event16 = { Updated: Updated13, Definitions: inventory(Updated13) };
// node_modules/@opencode/schema/dist/worktree.js
var StrategyID = Trim.pipe(check(isNonEmpty()), brand("Worktree.StrategyID"));
var CreateInput6 = Struct({
  projectID: ID11,
  from: optional3(AbsolutePath),
  branch: optional3(Trim.pipe(check(isNonEmpty()))),
  directory: optional3(AbsolutePath).annotate({
    description: "Parent directory for the new worktree. Uses the project's canonical configuration, then defaults to the server's data directory under worktree/<first six project ID characters>."
  }),
  name: optional3(String5)
}).annotate({ identifier: "Worktree.CreateInput" });
var RemoveInput = Struct({
  projectID: ID11,
  directory: AbsolutePath,
  force: Boolean3
}).annotate({ identifier: "Worktree.RemoveInput" });
var Info23 = Struct({
  directory: AbsolutePath
}).annotate({ identifier: "Worktree.Info" });
var Directory = Struct({
  directory: AbsolutePath,
  strategy: optional3(String5)
}).annotate({ identifier: "Worktree.Directory" });
var ListEntry = Struct({
  directory: AbsolutePath,
  type: Literals(["root", "worktree"])
}).annotate({ identifier: "Worktree.ListEntry" });

class OperationError extends TaggedError3()("Worktree.OperationError", {
  message: String5,
  forceRequired: optional3(Boolean3)
}) {
}
var List = ArraySchema(Directory).annotate({ identifier: "Worktree.List" });
var Updated14 = ephemeral({
  type: "worktree.updated",
  schema: { projectID: ID11 }
});
var Resolved = durable({
  type: "worktree.resolved",
  durable: { aggregate: "projectID", version: 1 },
  schema: {
    projectID: ID11,
    directory: AbsolutePath,
    previous: ID11,
    adopted: optional3(ArraySchema(ID11))
  }
});
var Event17 = { Updated: Updated14, Resolved, Definitions: inventory(Updated14, Resolved) };
// plugin/index.ts
import { fileURLToPath as fileURLToPath2 } from "node:url";
import { readFileSync as readFileSync3, lstatSync as lstatSync7 } from "node:fs";
import { setTimeout as delay2 } from "node:timers/promises";
import path10 from "node:path";

// shared/binding.ts
import { lstatSync as lstatSync2, readFileSync, realpathSync as realpathSync2 } from "node:fs";
import path2 from "node:path";
import { fileURLToPath } from "node:url";

// shared/platform.ts
import { closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
var windows = process.platform === "win32";

class PlatformError extends Error {
  code;
  constructor(code) {
    super(code);
    this.code = code;
  }
}
function transientReadError(error) {
  const code = error?.code ?? "";
  return ["EMFILE", "ENFILE", "EIO", "EAGAIN", "EBUSY"].includes(code) || windows && ["EPERM", "EACCES"].includes(code);
}
function writerTarget(kind, value) {
  let current = path.resolve(value);
  const missing = [];
  while (!lstatSync(current, { throwIfNoEntry: false })) {
    const parent = path.dirname(current);
    if (parent === current)
      break;
    missing.unshift(path.basename(current));
    current = parent;
  }
  const canonical = path.join(realpathSync.native(current), ...missing);
  return `${kind}:${process.platform === "win32" ? canonical.toLowerCase() : canonical}`;
}
var writerPortDenylist = new Set([25565, 26000, ...Array.from({ length: 16 }, (_, i) => 27015 + i), 27036, 27037, 28015, 28016, 28017, 28960]);
var STEP_HEADROOM_MS = 2500;
var requestBudget;
var writerTargets;
function requirePlatformWriteBoundary(headroomMs = 0) {
  requestBudget?.require(headroomMs);
}
function requirePlatformStoreFence(database, dataRoot) {
  requestBudget?.require();
  const targets = requestBudget?.writerFence ? requestBudget.writerFence.targets ?? [] : writerTargets;
  if (targets && (!targets.includes(writerTarget("store", path.dirname(database))) || dataRoot !== undefined && !targets.includes(writerTarget("scope", dataRoot))))
    throw new PlatformError("managed-step-conflict");
}
function windowsPath(value, allowMissing = false) {
  return windowsPaths([value], allowMissing)[0];
}
function windowsPaths(values, allowMissing = false, database) {
  return values.map((file) => database === undefined ? windowsPathsInner(file, allowMissing) : withOptionalSqliteSidecar(database, file, () => windowsPathsInner(file, allowMissing), () => windowsPathsInner(file, true)));
}
function windowsPathsInner(value, allowMissing) {
  if (value.includes("\x00") || value.length > 4096 || !/^[a-z]:[\\/]/i.test(value))
    throw new PlatformError("path-unverified");
  const normalized = value.replaceAll("/", "\\");
  const parts = normalized.slice(3).split("\\").filter(Boolean);
  if (parts.some((p) => p === "." || p === ".." || /[<>:"|?*\x00-\x1f]/.test(p) || /[. ]$/.test(p) || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(p)))
    throw new PlatformError("path-unverified");
  const clean = normalized.slice(0, 3) + parts.join("\\");
  let current = clean;
  const tail = [];
  while (!existsSync(current)) {
    const entry = lstatSync(current, { throwIfNoEntry: false });
    if (entry) {
      if (!entry.isSymbolicLink())
        try {
          statSync(current);
          continue;
        } catch (error) {
          if (transientReadError(error))
            throw error;
        }
      throw new PlatformError("symlink-escape");
    }
    if (!allowMissing)
      throw new PlatformError("path-unverified");
    tail.unshift(path.basename(current));
    const parent = path.dirname(current);
    if (parent === current)
      throw new PlatformError("path-unverified");
    current = parent;
  }
  for (let p = current;; p = path.dirname(p)) {
    if (lstatSync(p).isSymbolicLink())
      throw new PlatformError("symlink-escape");
    if (path.dirname(p) === p)
      break;
  }
  return path.join(realpathSync.native(current), ...tail);
}
var SQLITE_SIDECAR_SUFFIXES = ["-journal", "-wal", "-shm"];
function isSqliteSidecar(database, file) {
  return SQLITE_SIDECAR_SUFFIXES.some((suffix) => database + suffix === file);
}
function isStoreFile(file) {
  const name = path.basename(file).toLowerCase();
  return name === "progress.sqlite" || isSqliteSidecar("progress.sqlite", name);
}
function withOptionalSqliteSidecar(database, file, inspect, absent) {
  try {
    return inspect();
  } catch (error) {
    const e = error;
    const exact = e?.path === file || windows && typeof e?.path === "string" && path.normalize(e.path).toLowerCase() === path.normalize(file).toLowerCase();
    if (e?.code !== "ENOENT" || !exact || !isSqliteSidecar(database, file) || lstatSync(file, { throwIfNoEntry: false }))
      throw error;
    return absent();
  }
}
function isOwned(file) {
  if (windows) {
    lstatSync(file);
    return true;
  }
  return lstatSync(file).uid === process.getuid?.();
}
function sameWindowsDirectory(left, right) {
  return sameWindowsObject(left, right, true);
}
function sameWindowsObject(left, right, directory = false, options) {
  const [a, b] = windowsPaths([left, right], options?.allowMissing);
  const first = lstatSync(a, { bigint: true }), second = lstatSync(b, { bigint: true });
  return (!directory || first.isDirectory() && second.isDirectory()) && first.ino !== 0n && first.dev === second.dev && first.ino === second.ino;
}
function privatePaths(files) {
  return windows ? files.every((file) => {
    const s = lstatSync(file);
    return !s.isSymbolicLink() && (!s.isFile() || s.nlink === 1);
  }) : files.every((file) => {
    const s = lstatSync(file);
    return !s.isSymbolicLink() && s.uid === process.getuid?.() && (s.mode & 511) === (s.isDirectory() ? 448 : 384);
  });
}
function syncDirectory(dir) {
  if (windows)
    return;
  const fd = openSync(dir, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

// shared/plan-relations.ts
var PLAN_RELATIONS = 1;
var RELATION_LIMITS = { edges: 128, plans: 32, visits: 4096, snapshotBytes: 8 * 1024 * 1024 };
function validRelation(value, localPlan, action) {
  if (!record2(value) || !identifier2(value.plan))
    return false;
  if (value.kind === "discovered-from")
    return value.plan === localPlan && identifier2(value.item) && exact(value, "kind", "plan", "item");
  if (value.plan === localPlan)
    return false;
  const keys = action === "set" ? ["kind", "plan", "targetRev"] : ["kind", "plan"];
  if (value.kind === "child-plan")
    return exact(value, ...keys) && (action === "remove" || integer(value.targetRev, 1));
  return value.kind === "requires" && identifier2(value.item) && exact(value, ...keys, "item") && (action === "remove" || integer(value.targetRev));
}
var record2 = (v) => !!v && typeof v === "object" && !Array.isArray(v);
var integer = (v, min = 0) => Number.isSafeInteger(v) && Number(v) >= min;
var exact = (v, ...keys) => Object.keys(v).length === keys.length && keys.every((k) => Object.hasOwn(v, k));

// shared/progress.ts
var VERSION = 2;
var LIMITS = { requestBytes: 16384, documentBytes: 262144, pageSize: 20, maxPageSize: 50, chunkItems: 50, chunks: 32, planItems: 1000, responseBytes: 1048576 };
var BLOCKER_LIMITS = { textCodeUnits: 512, snapshotVisits: 128, inputBytes: 8 * 1024 * 1024, taskEntries: 1000 };

class ProgressError extends Error {
  code;
  revision;
  hint;
  constructor(code, revision, hint) {
    super(code);
    this.code = code;
    this.revision = revision;
    if (code === "invalid")
      this.hint = hint;
  }
}
function requireProgress(value, code = "invalid", revision) {
  if (!value)
    throw new ProgressError(code, revision);
}
function countItems(items) {
  const leaves = items.filter((i) => i.kind === "task");
  const done = leaves.filter((i) => i.status === "done").length;
  const skipped = leaves.filter((i) => i.status === "skipped").length;
  return { done, total: leaves.length - skipped, remaining: leaves.length - skipped - done, skipped };
}
var SEARCH_LIMITS = { plans: 64, membershipRows: 128, inputBytes: 8 * 1024 * 1024, hits: 50, ancestors: 8, responseBytes: 256 * 1024, queryBytes: 16 * 1024, queryPoints: 256, tokens: 16, cursorBytes: 4096, stateKeys: 50 };
var REPORTED_DURATIONS_LIMITS = {
  snapshotVisits: BLOCKER_LIMITS.snapshotVisits,
  inputBytes: BLOCKER_LIMITS.inputBytes,
  taskEntries: BLOCKER_LIMITS.taskEntries
};
function identifier2(value) {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/.test(value);
}
var BLOCKER_CATEGORIES = ["decision", "dependency", "review", "external", "other"];
function blockerText(value) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= BLOCKER_LIMITS.textCodeUnits && !value.includes("\x00");
}
function validBlockerInput(value) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return false;
  const b = value;
  return Object.keys(b).every((k) => ["category", "reason", "nextAction"].includes(k)) && (b.category === undefined || typeof b.category === "string" && BLOCKER_CATEGORIES.includes(b.category)) && (b.reason === undefined || blockerText(b.reason)) && (b.nextAction === undefined || blockerText(b.nextAction));
}
function validBlockerAnnotation(value, revision) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return false;
  const b = value;
  return Object.keys(b).every((k) => ["category", "reason", "nextAction", "reportedRevision", "reportedAt", "reporterSessionId", "attributedSessionId", "mode", "validAtRevision"].includes(k)) && (b.category === undefined || typeof b.category === "string" && BLOCKER_CATEGORIES.includes(b.category)) && (b.reason === undefined || blockerText(b.reason)) && (b.nextAction === undefined || blockerText(b.nextAction)) && Number.isSafeInteger(b.reportedRevision) && Number(b.reportedRevision) > 0 && Number(b.reportedRevision) <= revision && Number.isSafeInteger(b.validAtRevision) && b.validAtRevision === revision && typeof b.reportedAt === "string" && Number.isFinite(Date.parse(b.reportedAt)) && new Date(b.reportedAt).toISOString() === b.reportedAt && identifier2(b.reporterSessionId) && identifier2(b.attributedSessionId) && (b.mode === "direct" && b.reporterSessionId === b.attributedSessionId || b.mode === "parent-relay" && b.reporterSessionId !== b.attributedSessionId);
}
function parseRequest(value) {
  const r = parseReportRequest(value);
  requireProgress(r.op !== "handoff");
  return r;
}
function parseReportRequest(value) {
  validRequest(value && typeof value === "object" && !Array.isArray(value), "request");
  if (value.op === "handoff") {
    const r = value;
    requireProgress(Object.keys(r).every((k) => ["op", "oid", "summary", "outcome", "taskUpdate"].includes(k)) && identifier2(r.oid) && typeof r.summary === "string" && r.summary.trim().length > 0 && r.summary.length <= 200 && !/[\u0000\r\n\u2028\u2029]/.test(r.summary) && ["done", "partial", "blocked"].includes(r.outcome) && Buffer.byteLength(JSON.stringify(r)) <= LIMITS.requestBytes);
    if (Object.hasOwn(r, "taskUpdate")) {
      const t = r.taskUpdate;
      requireProgress(t && typeof t === "object" && !Array.isArray(t) && Object.keys(t).every((k) => ["plan", "rev", "changes"].includes(k)));
      const change = parseRequest({ op: "change", oid: r.oid, ...t });
      requireProgress(new Set(change.changes.map((c) => c.id)).size === change.changes.length);
    }
    return JSON.parse(JSON.stringify(r));
  }
  const r = value;
  const fields = {
    start: ["title", "items", "source"],
    read: ["page"],
    change: ["changes", "attributed"],
    revise: ["title", "items", "reopen"],
    stage: ["upload", "chunk", "items", "reopen"],
    commit: ["upload", "chunks", "title", "reopen"],
    link: ["child", "assign"],
    delegate: ["assign", "label"],
    bind: ["source", "confirm"],
    finish: ["outcome", "changes"],
    relate: ["item", "action", "relation"]
  };
  validRequest(Object.hasOwn(fields, r.op), "op");
  validRequest(identifier2(r.plan), "plan");
  const allowed = ["op", "plan", ...r.op === "read" ? [] : ["oid", "rev"], ...fields[r.op]];
  validRequest(Object.keys(r).every((k) => allowed.includes(k)), "fields");
  requireProgress(Buffer.byteLength(JSON.stringify(r)) <= LIMITS.requestBytes);
  if (r.op !== "read") {
    validRequest(identifier2(r.oid), "oid");
    validRequest(Number.isSafeInteger(r.rev) && r.rev >= 0, "rev");
  }
  if (r.page !== undefined)
    requireProgress(Number.isSafeInteger(r.page) && r.page >= 0);
  if (r.title !== undefined)
    validRequest(typeof r.title === "string" && r.title.trim().length > 0 && r.title.length <= 256, "title");
  if (r.source !== undefined)
    validRequest(typeof r.source === "string" && r.source.length > 0 && r.source.length <= 4096 && !r.source.includes("\x00"), "source");
  for (const f of ["confirm", "reopen"])
    if (r[f] !== undefined)
      requireProgress(typeof r[f] === "boolean");
  if (r.items !== undefined) {
    validRequest(Array.isArray(r.items) && r.items.length <= LIMITS.chunkItems, "items");
    for (const i of r.items) {
      validRequest(i && Object.keys(i).every((k) => ["id", "title", "kind", "status", "parentId", "dependencies", "blocker"].includes(k)) && identifier2(i.id) && typeof i.title === "string" && i.title.trim().length > 0 && i.title.length <= 512 && ["task", "group"].includes(i.kind), "items");
      if (i.status !== undefined)
        validRequest(["pending", "working", "blocked", "done", "skipped"].includes(i.status), "items");
      if (i.parentId !== undefined)
        validRequest(identifier2(i.parentId), "items");
      if (i.dependencies !== undefined)
        validRequest(Array.isArray(i.dependencies) && i.dependencies.length <= 16 && i.dependencies.every(identifier2), "items");
      if (Object.hasOwn(i, "blocker"))
        requireProgress(i.kind === "task" && (i.blocker === null || validBlockerInput(i.blocker)) && (i.blocker === null || i.status === undefined || i.status === "blocked"));
    }
  }
  if (r.changes !== undefined)
    requireProgress(Array.isArray(r.changes) && r.changes.length > 0 && r.changes.length <= 50 && r.changes.every((c) => c && Object.keys(c).every((k) => ["id", "status", "blocker"].includes(k)) && identifier2(c.id) && ["pending", "working", "blocked", "done", "skipped"].includes(c.status) && (!Object.hasOwn(c, "blocker") || c.blocker === null || c.status === "blocked" && validBlockerInput(c.blocker))));
  if (r.child !== undefined)
    requireProgress(identifier2(r.child));
  if (r.attributed !== undefined)
    requireProgress(identifier2(r.attributed));
  if (r.assign !== undefined)
    requireProgress(Array.isArray(r.assign) && r.assign.length <= LIMITS.planItems && r.assign.every(identifier2));
  if (Object.hasOwn(r, "label"))
    requireProgress(identifier2(r.label));
  if (r.upload !== undefined)
    requireProgress(identifier2(r.upload));
  if (r.chunk !== undefined)
    requireProgress(Number.isInteger(r.chunk) && r.chunk >= 0 && r.chunk < LIMITS.chunks);
  if (r.chunks !== undefined)
    requireProgress(Number.isInteger(r.chunks) && r.chunks > 0 && r.chunks <= LIMITS.chunks);
  if (r.outcome !== undefined)
    requireProgress(["finished", "cancelled", "failed"].includes(r.outcome));
  validRequest(r.op !== "start" || !!r.title && !!r.items, "start");
  requireProgress(r.op !== "change" || !!r.changes);
  requireProgress(r.op !== "revise" || !!r.items || !!r.title);
  requireProgress(r.op !== "stage" || !!r.upload && r.chunk !== undefined && !!r.items);
  requireProgress(r.op !== "commit" || !!r.upload && !!r.chunks);
  requireProgress(r.op !== "link" || !!r.child && !!r.assign);
  requireProgress(r.op !== "delegate" || Array.isArray(r.assign) && r.assign.length <= 50 && new Set(r.assign).size === r.assign.length);
  requireProgress(r.op !== "bind" || !!r.source);
  requireProgress(r.op !== "finish" || !!r.outcome);
  validRequest(r.op !== "relate" || identifier2(r.item) && (r.action === "set" || r.action === "remove") && validRelation(r.relation, r.plan, r.action), "relate");
  return JSON.parse(JSON.stringify(r));
}
var BLOCKER_SCHEMA = { anyOf: [{ type: "null" }, { type: "object", additionalProperties: false, properties: { category: { type: "string", enum: ["decision", "dependency", "review", "external", "other"] }, reason: { type: "string", minLength: 1, maxLength: 512 }, nextAction: { type: "string", minLength: 1, maxLength: 512 } } }], description: "Blocked tasks only. Optional complete replacement: category, nonblank reason and nextAction (each at most 512 JS code units, no NUL). Null clears details, not status; omit to retain only verified-current details." };
var BLOCKER_AGAIN = { anyOf: BLOCKER_SCHEMA.anyOf };
var REPORT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["op"],
  properties: {
    op: { type: "string", enum: ["start", "read", "change", "revise", "stage", "commit", "link", "delegate", "bind", "finish", "handoff", "relate"], description: "Plan operations require plan; mutations require oid/rev. Handoff takes op, oid, summary, outcome done/partial/blocked and optional taskUpdate; no top-level plan/rev. Delegate persists next-dispatch intent, not assignment. Read accepts only op, plan and optional page. Always include op, including routine change calls; if the host rejects a call with op: Missing key, resend the same call with op added and the same oid." },
    item: { type: "string", description: "Relate only: exact existing task ID in the local plan." },
    action: { enum: ["set", "remove"], description: "Relate only: attach/relink or remove one relation." },
    relation: { type: "object", additionalProperties: false, required: ["kind", "plan"], properties: {
      kind: { enum: ["requires", "child-plan", "discovered-from"] },
      plan: { type: "string" },
      item: { type: "string", description: "Exact target task for requires or same-plan discovered-from. Omit for child-plan." },
      targetRev: { type: "integer", minimum: 0, description: "Required when setting requires or child-plan: current target plan revision. Use 0 only for an absent requires task. Omit for discovered-from and all removals." }
    } },
    plan: { type: "string", description: "Plan operations only; omit for handoff. One stable identifier: 1-80 letters, digits, _, ., : or -, starting with a letter or digit. No wildcard/list syntax." },
    oid: { type: "string", description: "Required for every mutation; omit for read. Fresh identifier for each new mutation; reuse only to retry identical input." },
    rev: { type: "integer", minimum: 0, description: "Required for plan mutations; omit for read and handoff. New start uses 0. Read current revision before updating; use the returned rev." },
    title: { type: "string", description: "Required for start: nonempty plan title, at most 256 characters." },
    items: { type: "array", maxItems: 50, description: "Required for start: complete structure with stable item IDs, titles and kinds. Large structures use stage/commit. Empty/all-skipped plans cannot finish successfully.", items: { type: "object", properties: { id: { type: "string" }, title: { type: "string" }, kind: { enum: ["task", "group"] }, status: { enum: ["pending", "working", "blocked", "done", "skipped"] }, parentId: { type: "string" }, dependencies: { type: "array", items: { type: "string" } }, blocker: BLOCKER_AGAIN }, required: ["id", "title", "kind"], additionalProperties: false } },
    changes: { type: "array", minItems: 1, maxItems: 50, description: "Required for change; optional for coordinator finish. Finish commits explicit task changes and outcome atomically at rev; any refusal applies neither. Use 1–50 unique existing task IDs.", items: { type: "object", properties: { id: { type: "string" }, status: { enum: ["pending", "working", "blocked", "done", "skipped"] }, blocker: BLOCKER_SCHEMA }, required: ["id", "status"], additionalProperties: false } },
    taskUpdate: { type: "object", additionalProperties: false, required: ["plan", "rev", "changes"], description: "Handoff only: optional explicit atomic assigned-task update. Fresh read required; outcome never selects task status. Identical full-input retries only.", properties: { plan: { type: "string" }, rev: { type: "integer", minimum: 0 }, changes: { type: "array", minItems: 1, maxItems: 50, items: { type: "object", additionalProperties: false, required: ["id", "status"], properties: { id: { type: "string" }, status: { enum: ["pending", "working", "blocked", "done", "skipped"] }, blocker: BLOCKER_AGAIN } } } } },
    label: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$", description: "Delegate only. Select a disjoint pending assignment with [ap:LABEL] at the start of your native subagent description. Empty assign cancels this label in its declared plan." },
    child: { type: "string" },
    assign: { type: "array", items: { type: "string" } },
    attributed: { type: "string" },
    source: { type: "string" },
    confirm: { type: "boolean" },
    outcome: { enum: ["finished", "cancelled", "failed", "done", "partial", "blocked"] },
    summary: { type: "string", minLength: 1, maxLength: 200, description: "Handoff only: one safe nonblank line; no NUL/newlines. Literal rendering is not secret redaction." },
    reopen: { type: "boolean" },
    upload: { type: "string" },
    chunk: { type: "integer" },
    chunks: { type: "integer" },
    page: { type: "integer" }
  }
};
var VALIDATION_HINTS = {
  request: "Send one request object.",
  op: "Use a supported op: start, read, change, revise, stage, commit, link, delegate, bind, finish, handoff or relate.",
  relate: "Relate needs an existing local task, action set or remove, and exact target plan. Only requires names a target item. Set needs its observed plan revision (0 is only for absent requires tasks); remove omits it.",
  plan: "Use one concrete plan identifier (1-80 letters, digits, _, ., : or -, starting with a letter or digit); read does not accept wildcards.",
  fields: "Remove unsupported fields for this op. Read accepts only op, plan and optional 0-based page; omit page for a compact summary without items, or set page for paged detail. Mutations also require oid and rev.",
  oid: "Every mutation requires oid: a fresh identifier (1-80 letters, digits, _, ., : or -, starting with a letter or digit). Reuse only for an identical retry.",
  rev: "Every mutation requires rev: a nonnegative safe integer. Use rev:0 for a new start; read the current revision before updating.",
  title: "Use a nonempty title of at most 256 characters.",
  source: "Optional source must be a nonempty path string of at most 4096 characters without NUL.",
  items: "Items must be an array of at most 50 entries, each with id, nonempty title (at most 512 characters) and kind task or group; use valid statuses and identifiers.",
  start: "Start requires title and items, plus oid and rev. Use rev:0 for a new plan and include the complete item structure.",
  change: "Change updates existing task IDs only. Groups are not work: set a group status or change the item structure with revise."
};
function validRequest(value, hint) {
  if (!value)
    throw new ProgressError("invalid", undefined, VALIDATION_HINTS[hint]);
}

// shared/binding.ts
function readBinding(file) {
  const p = file instanceof URL ? file : path2.resolve(file);
  const stat = lstatSync2(p);
  requireProgress(!stat.isSymbolicLink() && stat.isFile() && (windows ? sameWindowsObject(windowsPath(file instanceof URL ? fileURLToPath(file) : file), realpathSync2.native(p)) && privatePaths([realpathSync2.native(p)]) : stat.uid === process.getuid?.() && (stat.mode & 511) === 384), "binding");
  const b = JSON.parse(readFileSync(p, "utf8"));
  requireProgress(b.protocolVersion === VERSION && b.schemaVersion === VERSION, "schema");
  requireProgress(typeof b.installId === "string" && typeof b.version === "string" && typeof b.storeId === "string" && path2.isAbsolute(b.database) && path2.basename(b.database) === "progress.sqlite", "binding");
  requireProgress(b.source && typeof b.source.id === "string" && typeof b.source.verified === "boolean", "binding");
  const roots = [path2.dirname(b.database), b.source.configRoot, b.source.dataRoot];
  if (windows) {
    const resolved = windowsPaths(roots);
    requireProgress(resolved.every((v, i) => sameWindowsDirectory(v, roots[i]) && isOwned(v)), "binding");
  } else
    for (const root of roots)
      requireProgress(path2.isAbsolute(root) && realpathSync2(root) === root, "binding");
  return b;
}
function verifyStore(store, b) {
  const envelope = store.list({ limit: 1 });
  requireProgress(envelope.storeId === b.storeId && envelope.sources.some((s) => s.id === b.source.id && s.configRoot === b.source.configRoot && s.dataRoot === b.source.dataRoot && s.verified === b.source.verified), "binding");
}

// shared/managed-binding.ts
import { closeSync as closeSync2, constants, fstatSync, fsyncSync as fsyncSync2, lstatSync as lstatSync3, openSync as openSync2, readSync, realpathSync as realpathSync3, readFileSync as readFileSync2, writeFileSync, linkSync, unlinkSync, renameSync } from "node:fs";
import path3 from "node:path";
import { homedir } from "node:os";
class ManagedBindingError extends Error {
  code;
  constructor(code = "managed-binding-invalid") {
    super(code);
    this.code = code;
  }
}
function need(value, code) {
  if (!value)
    throw new ManagedBindingError(code);
}
var markerText = '{"product":"openchamber-agent-progress-managed","format":1}';
function managedPath(value, missing = false) {
  if (windows)
    return windowsPath(value, missing);
  need(value.length <= 4096 && !value.includes("\x00") && path3.isAbsolute(value) && path3.resolve(value) === value, "managed-path-unverified");
  let current = value;
  while (!lstatSync3(current, { throwIfNoEntry: false })) {
    need(missing, "managed-path-unverified");
    const parent = path3.dirname(current);
    need(parent !== current, "managed-path-unverified");
    current = parent;
  }
  need(realpathSync3(current) === current && !lstatSync3(current).isSymbolicLink(), "managed-path-unverified");
  return value;
}
function managedSourceRoots(env = process.env) {
  need(!env.OPENCODE_DB && !env.OPENCODE_CONFIG_DIR, "managed-scope-unsupported");
  if (windows) {
    const home = env.HOME ?? homedir();
    const config = env.XDG_CONFIG_HOME ?? path3.join(home, ".config"), data = env.XDG_DATA_HOME ?? path3.join(home, ".local/share");
    const inputs = [...env.XDG_CONFIG_HOME === undefined || env.XDG_DATA_HOME === undefined ? [home] : [], config, data];
    const roots = windowsPaths([...inputs, path3.join(config, "opencode"), path3.join(data, "opencode")], true);
    return { configRoot: roots[inputs.length], dataRoot: roots[inputs.length + 1] };
  }
  const home = () => managedPath(env.HOME ?? homedir(), true);
  const base = (key, fallback) => managedPath(env[key] !== undefined ? env[key] : path3.join(home(), fallback), true);
  return {
    configRoot: managedPath(path3.join(base("XDG_CONFIG_HOME", ".config"), "opencode"), true),
    dataRoot: managedPath(path3.join(base("XDG_DATA_HOME", ".local/share"), "opencode"), true)
  };
}
function managedBindingFile(env = process.env) {
  const { dataRoot } = managedSourceRoots(env);
  const proposed = path3.join(dataRoot, "agent-progress-managed");
  const root = windows ? windowsPaths([proposed, path3.join(proposed, ".ownership.json"), path3.join(proposed, "progress-binding.json")], true)[0] : managedPath(proposed, true);
  const stat = lstatSync3(root, { throwIfNoEntry: false });
  if (stat) {
    need(stat.isDirectory() && privatePaths([root]));
    const marker = path3.join(root, ".ownership.json");
    const m = lstatSync3(marker, { throwIfNoEntry: false });
    need(m?.isFile() && !m.isSymbolicLink() && m.size === Buffer.byteLength(markerText) && privatePaths([marker]) && readFileSync2(marker, "utf8") === markerText);
  }
  return path3.join(root, "progress-binding.json");
}
function readManagedBinding(env = process.env) {
  const file = managedBindingFile(env);
  if (!lstatSync3(file, { throwIfNoEntry: false }))
    return;
  let binding;
  try {
    binding = readBinding(file);
  } catch (e) {
    if (e instanceof SyntaxError)
      throw new ManagedBindingError;
    throw e;
  }
  const roots = managedSourceRoots(env);
  need(binding.source.configRoot === roots.configRoot && binding.source.dataRoot === roots.dataRoot);
  need(![roots.configRoot, roots.dataRoot, path3.dirname(file)].includes(path3.dirname(binding.database)));
  need([roots.configRoot, roots.dataRoot].every((root) => lstatSync3(root).isDirectory() && isOwned(root)));
  return binding;
}

// shared/release.ts
var RELEASE = "2.0.1";

// shared/cleanup.ts
import { DatabaseSync } from "node:sqlite";
import { randomUUID, createHash } from "node:crypto";
import { openSync as openSync3, closeSync as closeSync3, lstatSync as lstatSync4, unlinkSync as unlinkSync2, realpathSync as realpathSync4 } from "node:fs";
import path4 from "node:path";
var definitions = {
  cleanup_format: "CREATE TABLE cleanup_format(singleton INTEGER PRIMARY KEY CHECK(singleton=1), version INTEGER NOT NULL CHECK(version=1))",
  cleanup_state: "CREATE TABLE cleanup_state(source TEXT NOT NULL, plan TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN('visible','archived','deleted')), generation INTEGER NOT NULL CHECK(generation>0), oid TEXT NOT NULL, request_hash TEXT NOT NULL, receipt TEXT NOT NULL CHECK(json_valid(receipt)), PRIMARY KEY(source,plan))"
};
for (const table of ["plans", "chunks", "captures", "revisions", "contributions", "receipts"]) {
  const key = table === "plans" ? "id" : "plan";
  for (const event of ["INSERT", "UPDATE"]) {
    const name = `cleanup_guard_${table}_${event.toLowerCase()}`;
    const predicate = (row) => `EXISTS(SELECT 1 FROM cleanup_state WHERE source=${row}.source AND plan=${row}.${key} AND state IN('archived','deleted'))`;
    definitions[name] = `CREATE TRIGGER ${name} BEFORE ${event} ON ${table} WHEN ${predicate("NEW")}${event === "UPDATE" ? ` OR ${predicate("OLD")}` : ""} BEGIN SELECT RAISE(ABORT, 'cleanup-closed'); END`;
  }
}
var normalized = (sql) => sql.trim().replace(/\s+/g, " ");
function cleanupInstalled(db) {
  requireProgress(Number(db.prepare("PRAGMA user_version").get().user_version) === 2, "schema");
  const rows = db.prepare("SELECT name,sql FROM sqlite_master WHERE name GLOB 'cleanup_*'").all();
  if (!rows.length)
    return false;
  requireProgress(rows.length === Object.keys(definitions).length, "schema");
  for (const row of rows)
    requireProgress(typeof row.name === "string" && definitions[row.name] !== undefined && normalized(String(row.sql)) === normalized(definitions[row.name]), "schema");
  const format = db.prepare("SELECT * FROM cleanup_format").all();
  requireProgress(format.length === 1 && format[0].singleton === 1 && format[0].version === 1, "schema");
  return true;
}
function cleanupState(db, source, plan) {
  return db.prepare("SELECT * FROM cleanup_state WHERE source=? AND plan=?").get(source, plan);
}
function parseCleanup(action, value) {
  requireProgress(["archive", "restore", "delete"].includes(action));
  requireProgress(value && typeof value === "object" && !Array.isArray(value));
  const r = value;
  const fields = ["storeId", "source", "plan", "rev", "cleanupRev", "oid", ...action === "delete" ? ["confirmed"] : [], ...action !== "restore" ? ["active"] : []];
  requireProgress(Object.keys(r).every((k) => fields.includes(k)));
  requireProgress(identifier2(r.storeId) && identifier2(r.source) && identifier2(r.plan) && identifier2(r.oid));
  requireProgress(Number.isSafeInteger(r.rev) && r.rev > 0 && Number.isSafeInteger(r.cleanupRev) && r.cleanupRev >= 0 && r.cleanupRev < Number.MAX_SAFE_INTEGER);
  requireProgress(action !== "delete" || r.confirmed === true);
  requireProgress(!Object.hasOwn(r, "active") || r.active === true);
  return r;
}
function requestHash(action, r) {
  return createHash("sha256").update(JSON.stringify([action, r.storeId, r.source, r.plan, r.rev, r.cleanupRev, r.oid, r.confirmed ?? false, ...r.active === true ? [true] : []])).digest("hex");
}
function preflight(db, action, r, installed) {
  requireProgress(db.prepare("SELECT store_id FROM meta WHERE singleton=1").get()?.store_id === r.storeId, "conflict");
  const state = installed ? cleanupState(db, r.source, r.plan) : undefined;
  if (state?.oid === r.oid) {
    requireProgress(state.request_hash === requestHash(action, r), "operation-reused");
    return JSON.parse(String(state.receipt));
  }
  requireProgress((state?.generation ?? 0) === r.cleanupRev, "conflict");
  const row = db.prepare("SELECT snapshot,revision FROM plans WHERE source=? AND id=?").get(r.source, r.plan);
  requireProgress(row && state?.state !== "deleted", "not-found");
  requireProgress(row.revision === r.rev, "conflict");
  let p;
  try {
    p = JSON.parse(String(row.snapshot));
  } catch {
    throw new ProgressError("corrupt");
  }
  requireProgress(p.id === r.plan && p.sourceId === r.source && p.revision === r.rev, "corrupt");
  const closed = ["finished", "cancelled", "failed"].includes(p.lifecycle);
  requireProgress(action === "restore" ? p.lifecycle === "active" || closed : r.active === true ? p.lifecycle === "active" : closed, "closed");
  requireProgress(action === "restore" ? state?.state === "archived" : action === "delete" || !state || state.state === "visible", "closed");
}
function backup(db, file) {
  const parent = path4.dirname(file);
  const owned = lstatSync4(parent);
  requireProgress(owned.isDirectory() && !owned.isSymbolicLink() && privatePaths([parent]), "binding");
  if (windows) {
    const secured = [parent, file];
    const resolved = windowsPaths(secured);
    requireProgress(sameWindowsDirectory(resolved[0], parent) && resolved.every((v, i) => sameWindowsObject(v, secured[i])) && privatePaths(secured), "binding");
    for (const suffix of SQLITE_SIDECAR_SUFFIXES) {
      const sidecar = file + suffix;
      withOptionalSqliteSidecar(file, sidecar, () => {
        if (!lstatSync4(sidecar, { throwIfNoEntry: false }))
          return;
        const [name] = windowsPaths([sidecar], true);
        requireProgress(sameWindowsObject(name, sidecar, false, { allowMissing: true }) && privatePaths([sidecar]), "binding");
      }, () => {
        requireProgress(sameWindowsDirectory(resolved[0], parent), "binding");
      });
    }
  } else
    requireProgress(realpathSync4(parent) === parent, "binding");
  const destination = path4.join(path4.dirname(file), `cleanup-backup-${randomUUID()}.sqlite`);
  const fd = openSync3(destination, "wx", 384);
  closeSync3(fd);
  let copy;
  try {
    if (windows)
      requireProgress(sameWindowsObject(windowsPaths([destination])[0], destination), "binding");
    requireProgress(privatePaths([destination]), "binding");
    db.prepare("VACUUM INTO ?").run(destination);
    const stat = lstatSync4(destination);
    requireProgress(stat.isFile() && !stat.isSymbolicLink() && privatePaths([parent, destination]), "binding");
    if (windows)
      requireProgress(sameWindowsObject(windowsPaths([destination])[0], destination), "binding");
    copy = new DatabaseSync(destination, { readOnly: true });
    requireProgress(copy.prepare("PRAGMA integrity_check").get()?.integrity_check === "ok" && copy.prepare("PRAGMA foreign_key_check").all().length === 0, "corrupt");
    requireProgress(copy.prepare("PRAGMA user_version").get()?.user_version === 2 && copy.prepare("SELECT store_id FROM meta").get()?.store_id === db.prepare("SELECT store_id FROM meta").get()?.store_id, "corrupt");
  } catch (e) {
    copy?.close();
    copy = undefined;
    unlinkSync2(destination);
    throw e;
  } finally {
    copy?.close();
  }
}
function mutateCleanup(db, file, action, value, transaction) {
  const r = parseCleanup(action, value);
  const initial = transaction(false, () => {
    const installed = cleanupInstalled(db);
    return { installed, replay: preflight(db, action, r, installed) };
  });
  if (initial.replay)
    return initial.replay;
  if (!initial.installed)
    backup(db, file);
  return transaction(true, () => {
    const installed = cleanupInstalled(db);
    const replay = preflight(db, action, r, installed);
    if (replay)
      return replay;
    if (!installed) {
      for (const sql of Object.values(definitions))
        db.exec(sql);
      db.exec("INSERT INTO cleanup_format VALUES(1,1)");
    }
    const receipt = { storeId: r.storeId, source: r.source, plan: r.plan, cleanup: { state: action === "archive" ? "archived" : action === "restore" ? "visible" : "deleted", revision: r.cleanupRev + 1 }, oid: r.oid };
    db.prepare("INSERT INTO cleanup_state VALUES(?,?,?,?,?,?,?) ON CONFLICT(source,plan) DO UPDATE SET state=excluded.state,generation=excluded.generation,oid=excluded.oid,request_hash=excluded.request_hash,receipt=excluded.receipt").run(r.source, r.plan, receipt.cleanup.state, receipt.cleanup.revision, r.oid, requestHash(action, r), JSON.stringify(receipt));
    if (action === "delete")
      for (const table of ["contributions", "revisions", "captures", "chunks", "receipts", "plans"])
        db.prepare(`DELETE FROM ${table} WHERE source=? AND ${table === "plans" ? "id" : "plan"}=?`).run(r.source, r.plan);
    return receipt;
  });
}

// shared/document-comparison.ts
var CAPTURE_LIMITS = {
  rows: 128,
  entries: 50,
  responseBytes: 262144,
  cursorBytes: 4096,
  queryBytes: 16384,
  snapshotBytes: 1048576,
  documentBytes: 262144,
  lines: 20000,
  steps: 1e6,
  traceCells: 1e6,
  renderedLines: 2000,
  renderedBytes: 131072
};
function compareCaptureText(before, after) {
  const bytes = (s) => new TextEncoder().encode(s).length;
  if (bytes(before) > CAPTURE_LIMITS.documentBytes || bytes(after) > CAPTURE_LIMITS.documentBytes)
    return { state: "limited", reason: "bytes" };
  const lines = (s) => {
    const out = [];
    let start = 0;
    for (let i = 0;i < s.length; i++)
      if (s[i] === `
`) {
        if (out.length === CAPTURE_LIMITS.lines)
          return null;
        out.push(s.slice(start, i + 1));
        start = i + 1;
      }
    if (start < s.length) {
      if (out.length === CAPTURE_LIMITS.lines)
        return null;
      out.push(s.slice(start));
    }
    return out;
  };
  const a = lines(before), b = lines(after);
  if (!a || !b)
    return { state: "limited", reason: "lines" };
  if (before === after)
    return { state: "equal" };
  const intern = new Map;
  const ids = (values) => values.map((s) => {
    let id = intern.get(s);
    if (id === undefined) {
      id = intern.size;
      intern.set(s, id);
    }
    return id;
  });
  const aa = ids(a), bb = ids(b), n = a.length, m = b.length;
  const trace = [];
  const v = new Map([[1, 0]]);
  let steps = 0, cells = 0, found = -1;
  outer:
    for (let d = 0;d <= n + m; d++) {
      cells += v.size;
      if (cells > CAPTURE_LIMITS.traceCells)
        return { state: "limited", reason: "work" };
      trace.push(new Map(v));
      for (let k = -d;k <= d; k += 2) {
        if (++steps > CAPTURE_LIMITS.steps)
          return { state: "limited", reason: "work" };
        let x = k === -d || k !== d && (v.get(k - 1) ?? -1) < (v.get(k + 1) ?? -1) ? v.get(k + 1) ?? 0 : (v.get(k - 1) ?? 0) + 1;
        let y = x - k;
        while (x < n && y < m && aa[x] === bb[y]) {
          x++;
          y++;
          if (++steps > CAPTURE_LIMITS.steps)
            return { state: "limited", reason: "work" };
        }
        v.set(k, x);
        if (x >= n && y >= m) {
          found = d;
          break outer;
        }
      }
    }
  const operations = [];
  let x = n, y = m;
  for (let d = found;d >= 0; d--) {
    const previous = trace[d], k = x - y;
    const pk = k === -d || k !== d && (previous.get(k - 1) ?? -1) < (previous.get(k + 1) ?? -1) ? k + 1 : k - 1;
    const px = previous.get(pk) ?? 0, py = px - pk;
    while (x > px && y > py) {
      operations.push({ kind: "context", value: a[--x] });
      y--;
    }
    if (d > 0) {
      if (x === px)
        operations.push({ kind: "added", value: b[--y] });
      else
        operations.push({ kind: "removed", value: a[--x] });
    }
  }
  operations.reverse();
  let oldLine = 1, newLine = 1, added = 0, removed = 0;
  const positioned = operations.map((o) => {
    const ending = o.value.endsWith(`\r
`) ? "crlf" : o.value.endsWith(`
`) ? "lf" : "none";
    if (o.kind === "added")
      added++;
    if (o.kind === "removed")
      removed++;
    return { kind: o.kind, oldLine: o.kind === "added" ? null : oldLine++, newLine: o.kind === "removed" ? null : newLine++, text: o.value.slice(0, o.value.length - (ending === "crlf" ? 2 : ending === "lf" ? 1 : 0)), ending };
  });
  const ranges = [];
  for (let i = 0;i < positioned.length; i++)
    if (positioned[i].kind !== "context") {
      const start = Math.max(0, i - 3), end = Math.min(positioned.length, i + 4), last = ranges.at(-1);
      if (last && start <= last[1])
        last[1] = end;
      else
        ranges.push([start, end]);
    }
  let count = 0, size = 0, previousEnd = 0;
  const hunks = [];
  for (const [start, end] of ranges) {
    count += end - start;
    if (count > CAPTURE_LIMITS.renderedLines)
      return { state: "limited", reason: "output" };
    const kept = positioned.slice(start, end);
    for (const line of kept) {
      size += bytes(line.text);
      if (size > CAPTURE_LIMITS.renderedBytes)
        return { state: "limited", reason: "output" };
    }
    const oldStart = kept.find((l) => l.oldLine !== null)?.oldLine ?? positioned.slice(0, start).filter((l) => l.oldLine !== null).length + 1;
    const newStart = kept.find((l) => l.newLine !== null)?.newLine ?? positioned.slice(0, start).filter((l) => l.newLine !== null).length + 1;
    hunks.push({ oldStart, newStart, omittedBefore: start - previousEnd, lines: kept });
    previousEnd = end;
  }
  return { state: "diff", hunks, omittedAfter: positioned.length - previousEnd, added, removed };
}

// shared/document-captures.ts
var integer2 = (v, min = 0) => Number.isSafeInteger(v) && Number(v) >= min;
var same = (a, b) => a.sourceId === b.sourceId && a.verified === b.verified;
var validTime = (v) => typeof v === "string" && v.length <= 40 && Number.isFinite(Date.parse(v));
function head2(db, binding, r) {
  requireProgress(identifier2(r.storeId) && identifier2(r.source) && identifier2(r.plan) && integer2(r.cleanupRev));
  requireProgress(r.binding && same(binding, r.binding), "conflict");
  const meta = db.prepare("SELECT CASE WHEN length(store_id)<=80 THEN store_id END AS store_id,enabled FROM meta WHERE singleton=1").get();
  requireProgress(meta.store_id === r.storeId, "conflict");
  const row = db.prepare(`SELECT revision, length(CAST(snapshot AS BLOB)) AS bytes,
    CASE WHEN length(CAST(snapshot AS BLOB))<=? AND json_type(snapshot,'$.id')='text' THEN substr(json_extract(snapshot,'$.id'),1,81) END AS snapshot_id,
    CASE WHEN length(CAST(snapshot AS BLOB))<=? AND json_type(snapshot,'$.sourceId')='text' THEN substr(json_extract(snapshot,'$.sourceId'),1,81) END AS snapshot_source,
    CASE WHEN length(CAST(snapshot AS BLOB))<=? AND json_type(snapshot,'$.revision')='integer' THEN json_extract(snapshot,'$.revision') END AS snapshot_revision,
    CASE WHEN length(CAST(snapshot AS BLOB))<=? THEN
      CASE WHEN length(CAST(json_extract(snapshot,'$.document') AS BLOB))<=32768 THEN json_extract(snapshot,'$.document') END
    END AS document FROM plans WHERE source=? AND id=?`).get(CAPTURE_LIMITS.snapshotBytes, CAPTURE_LIMITS.snapshotBytes, CAPTURE_LIMITS.snapshotBytes, CAPTURE_LIMITS.snapshotBytes, r.source, r.plan);
  requireProgress(row, "not-found");
  requireProgress(integer2(row.revision, 1) && Number(row.bytes) <= CAPTURE_LIMITS.snapshotBytes, "corrupt");
  requireProgress(row.snapshot_id === r.plan && row.snapshot_source === r.source && row.snapshot_revision === row.revision, "corrupt");
  const cleanup = (cleanupInstalled(db) ? cleanupState(db, r.source, r.plan) : undefined) ?? { generation: 0, state: "visible" };
  requireProgress(Number(cleanup.generation) === r.cleanupRev && cleanup.state !== "deleted", "conflict");
  requireProgress(typeof row.document === "string", "corrupt");
  let doc;
  try {
    doc = JSON.parse(row.document);
  } catch {
    requireProgress(false, "corrupt");
  }
  requireProgress(doc && typeof doc === "object" && !Array.isArray(doc) && ["unbound", "captured", "denied", "missing", "moved", "oversized", "non-text", "unavailable", "changed-during-read"].includes(String(doc.state)) && typeof doc.checklistSynchronized === "boolean", "corrupt");
  for (const key of ["path", "canonicalPath"])
    requireProgress(doc[key] === undefined || typeof doc[key] === "string" && doc[key].length <= 4096, "corrupt");
  requireProgress(doc.captureId === undefined || integer2(doc.captureId, 1), "corrupt");
  requireProgress(doc.checkedAt === undefined || validTime(doc.checkedAt), "corrupt");
  return {
    identity: { ...r, binding: { ...binding }, protocolVersion: 2, schemaVersion: 2, documentCaptureComparison: 1, sourceBinding: { ...binding } },
    current: { revision: Number(row.revision), captureId: doc.captureId ?? null, state: String(doc.state), checklistSynchronized: doc.checklistSynchronized, checkedAt: doc.checkedAt ?? null, path: doc.path ?? null, currentFile: "not-rechecked", captureEnabled: Boolean(meta.enabled) }
  };
}
var projection = `id, revision,
 CASE WHEN length(CAST(source AS BLOB))<=80 THEN source END AS source,
 CASE WHEN length(CAST(plan AS BLOB))<=80 THEN plan END AS plan,
 CASE WHEN length(CAST(hash AS BLOB))=64 THEN hash END AS hash,
 CASE WHEN length(CAST(captured_at AS BLOB))<=40 THEN captured_at END AS captured_at,
 CASE WHEN length(CAST(canonical_path AS BLOB))<=16384 THEN substr(canonical_path,1,4097) END AS canonical_path`;
function entry(row) {
  requireProgress(integer2(row.id, 1) && integer2(row.revision, 1) && identifier2(row.source) && identifier2(row.plan) && typeof row.hash === "string" && /^[a-f0-9]{64}$/.test(row.hash) && validTime(row.captured_at) && typeof row.canonical_path === "string" && row.canonical_path.length <= 4096 && !row.canonical_path.includes("\x00"), "corrupt");
  return { id: row.id, revision: row.revision, hash: row.hash, capturedAt: row.captured_at, path: row.canonical_path };
}
function decodeCursor(raw, r) {
  requireProgress(Buffer.byteLength(raw) <= CAPTURE_LIMITS.cursorBytes && /^[A-Za-z0-9_-]+$/.test(raw));
  let c;
  try {
    c = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  } catch {
    requireProgress(false);
  }
  requireProgress(c && typeof c === "object" && Object.keys(c).length === 4 && integer2(c.ceiling) && c.ceiling < Number.MAX_SAFE_INTEGER && integer2(c.revision, 1) && integer2(c.before, 1) && c.before <= c.ceiling + 1);
  const i = c.identity;
  requireProgress(i && i.storeId === r.storeId && i.source === r.source && i.plan === r.plan && i.cleanupRev === r.cleanupRev && i.binding && same(i.binding, r.binding), "conflict");
  return { identity: r, ceiling: c.ceiling, revision: c.revision, before: c.before };
}
function captureIndex(db, binding, r, cursor) {
  const h = head2(db, binding, r);
  const max = Number(db.prepare("SELECT coalesce(max(id),0) AS id FROM captures").get().id);
  requireProgress(integer2(max) && max < Number.MAX_SAFE_INTEGER, "corrupt");
  const c = cursor !== undefined ? decodeCursor(cursor, r) : { identity: r, ceiling: max, revision: h.current.revision, before: max + 1 };
  requireProgress(c.revision <= h.current.revision, "conflict");
  const rows = db.prepare(`SELECT ${projection} FROM captures WHERE id<? AND id<=? ORDER BY id DESC LIMIT ?`).all(c.before, c.ceiling, CAPTURE_LIMITS.rows);
  const out = { ...h.identity, data: [], nextCursor: null, exhausted: false, scanned: 0, revision: c.revision, limit: null };
  let before = c.before;
  for (const row of rows) {
    const e = entry(row);
    const qualifies = row.source === r.source && row.plan === r.plan && e.revision <= c.revision;
    if (qualifies) {
      if (out.data.length === CAPTURE_LIMITS.entries) {
        out.limit = "entries";
        break;
      }
      if (Buffer.byteLength(JSON.stringify({ ...out, data: [...out.data, e] })) > CAPTURE_LIMITS.responseBytes - CAPTURE_LIMITS.cursorBytes - 1024) {
        out.limit = "bytes";
        break;
      }
      out.data.push(e);
    }
    before = e.id;
    out.scanned++;
  }
  out.exhausted = out.scanned === rows.length && rows.length < CAPTURE_LIMITS.rows;
  if (!out.exhausted) {
    out.limit ??= "rows";
    out.nextCursor = Buffer.from(JSON.stringify({ ...c, before })).toString("base64url");
  }
  requireProgress(Buffer.byteLength(JSON.stringify(out)) <= CAPTURE_LIMITS.responseBytes, "corrupt");
  return out;
}
function captureComparison(db, binding, r, before, after) {
  requireProgress(integer2(before, 1) && integer2(after, 1) && before <= after);
  const h = head2(db, binding, r);
  const read = (id) => {
    const row = db.prepare(`SELECT ${projection},length(CAST(text AS BLOB)) AS bytes FROM captures WHERE id=? AND source=? AND plan=?`).get(id, r.source, r.plan);
    requireProgress(row, "not-found");
    return { entry: entry(row), bytes: Number(row.bytes) };
  };
  const a = read(before), b = before === after ? a : read(after);
  const out = { ...h.identity, before: a.entry, after: b.entry, current: h.current, result: { state: "limited", reason: "bytes" } };
  if (a.bytes <= CAPTURE_LIMITS.documentBytes && b.bytes <= CAPTURE_LIMITS.documentBytes && a.bytes >= 0 && b.bytes >= 0) {
    const body = (id) => String(db.prepare("SELECT text FROM captures WHERE id=?").get(id).text);
    const text = body(before);
    out.result = compareCaptureText(text, before === after ? text : body(after));
  }
  if (Buffer.byteLength(JSON.stringify(out)) > CAPTURE_LIMITS.responseBytes)
    out.result = { state: "limited", reason: "output" };
  requireProgress(Buffer.byteLength(JSON.stringify(out)) <= CAPTURE_LIMITS.responseBytes, "corrupt");
  return out;
}

// shared/plan-task-search.ts
import { createHash as createHash2 } from "node:crypto";

// shared/plan-graph.ts
var GRAPH_LIMITS = { inputBytes: 8 * 1024 * 1024, queryBytes: 16 * 1024, items: 1000, dependencies: 16 };
var graphInteger = (v, min = 0) => Number.isSafeInteger(v) && Number(v) >= min;
var graphRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);
function graphCheck(v) {
  if (!v)
    throw new ProgressError("corrupt");
}
function graphItems(value, wire = false) {
  graphCheck(Array.isArray(value) && value.length <= GRAPH_LIMITS.items);
  const items = value.map((v) => {
    graphCheck(graphRecord(v));
    if (wire)
      graphCheck(Object.keys(v).length === 5 && Object.keys(v).every((k) => ["id", "kind", "status", "parentId", "dependencies"].includes(k)));
    graphCheck(identifier2(v.id) && (v.kind === "task" || v.kind === "group") && typeof v.status === "string" && ["pending", "working", "blocked", "done", "skipped"].includes(v.status));
    const parentId = !wire && v.parentId === undefined ? null : v.parentId;
    const dependencies = !wire && v.dependencies === undefined ? [] : v.dependencies;
    graphCheck(parentId === null || identifier2(parentId));
    graphCheck(Array.isArray(dependencies) && dependencies.length <= GRAPH_LIMITS.dependencies && dependencies.every(identifier2));
    return { id: v.id, kind: v.kind, status: v.status, parentId, dependencies: [...dependencies] };
  });
  graphCheck(validItemGraph(items));
  return items;
}
function validItemGraph(items) {
  const byId = new Map(items.map((item) => [item.id, item]));
  if (byId.size !== items.length)
    return false;
  let hasParents = false, hasDependencies = false;
  for (const item of items) {
    if (item.parentId != null) {
      if (byId.get(item.parentId)?.kind !== "group")
        return false;
      hasParents = true;
    }
    if (item.dependencies?.length) {
      if (item.dependencies.some((id) => byId.get(id)?.kind !== "task"))
        return false;
      hasDependencies = true;
    }
  }
  return (!hasParents || acyclic((item) => item.parentId == null ? [] : [item.parentId])) && (!hasDependencies || acyclic((item) => item.dependencies ?? []));
  function acyclic(edges) {
    const done = new Set;
    const visiting = new Set;
    for (const item of items) {
      if (done.has(item.id))
        continue;
      const stack = [{ id: item.id, exit: false }];
      while (stack.length) {
        const { id, exit } = stack.pop();
        if (exit) {
          visiting.delete(id);
          done.add(id);
        } else if (!done.has(id)) {
          if (visiting.has(id))
            return false;
          visiting.add(id);
          stack.push({ id, exit: true });
          for (const target of edges(byId.get(id)))
            stack.push({ id: target, exit: false });
        }
      }
    }
    return true;
  }
}

// shared/change-digest.ts
var DIGEST_LIMITS = { snapshots: 128, bytes: 8 * 1024 * 1024, tasks: 50, references: 4, responseBytes: 256 * 1024 };
function emptyEvents() {
  return { added: 0, removed: 0, revised: 0, completed: 0, reopened: 0, blocked: 0, unblocked: 0, skipped: 0, unskipped: 0 };
}
var facts = (i) => ({ title: i.title, status: i.status, parentId: i.parentId ?? null, dependencies: [...new Set(i.dependencies ?? [])].sort() });
var tasks = (p) => new Map(p.items.filter((i) => i.kind === "task").map((i) => [i.id, i]));
function compareTasks(before, after) {
  const a = tasks(before), b = tasks(after), changes = [];
  for (const id of [...new Set([...a.keys(), ...b.keys()])].sort()) {
    const old = a.get(id), next = b.get(id), facets = [];
    if (!old) {
      facets.push("added");
      if (next.status === "blocked")
        facets.push("blocked");
    } else if (!next)
      facets.push("removed");
    else {
      if (old.status !== "done" && next.status === "done")
        facets.push("completed");
      if (old.status === "done" && next.status !== "done")
        facets.push("reopened");
      if (old.status !== "blocked" && next.status === "blocked")
        facets.push("blocked");
      if (old.status === "blocked" && next.status !== "blocked")
        facets.push("unblocked");
      if (old.status !== "skipped" && next.status === "skipped")
        facets.push("skipped");
      if (old.status === "skipped" && next.status !== "skipped")
        facets.push("unskipped");
      const x = facts(old), y = facts(next);
      if (x.title !== y.title || x.parentId !== y.parentId || JSON.stringify(x.dependencies) !== JSON.stringify(y.dependencies))
        facets.push("revised");
    }
    if (facets.length)
      changes.push({ id, reference: { from: before.revision, to: after.revision, reportedAt: after.reportedAt, facets, before: old ? facts(old) : null, after: next ? facts(next) : null } });
  }
  return changes;
}
function endpointCounts(before, after) {
  const scope = { addedCounted: 0, removedCounted: 0, skipped: 0, unskipped: 0, addedDone: 0, removedDone: 0, completed: 0, reopened: 0 };
  const a = tasks(before), b = tasks(after);
  for (const id of new Set([...a.keys(), ...b.keys()])) {
    const old = a.get(id), next = b.get(id);
    if (!old) {
      if (next.status !== "skipped")
        scope.addedCounted++;
      if (next.status === "done")
        scope.addedDone++;
    } else if (!next) {
      if (old.status !== "skipped")
        scope.removedCounted++;
      if (old.status === "done")
        scope.removedDone++;
    } else {
      if (old.status !== "skipped" && next.status === "skipped")
        scope.skipped++;
      if (old.status === "skipped" && next.status !== "skipped")
        scope.unskipped++;
      if (old.status !== "done" && next.status === "done")
        scope.completed++;
      if (old.status === "done" && next.status !== "done")
        scope.reopened++;
    }
  }
  return { before: countItems(before.items), after: countItems(after.items), scope };
}
function aggregatePair(result, before, after, target) {
  for (const { id, reference } of compareTasks(before, after)) {
    for (const facet of reference.facets)
      result.summary.events[facet]++;
    let row = result.tasks.find((t) => t.id === id);
    if (!row && result.tasks.length >= DIGEST_LIMITS.tasks) {
      result.details.omittedTasks = true;
      result.details.omittedTaskCount = null;
      result.details.truncated = true;
      continue;
    }
    if (!row) {
      const atTarget = target.items.find((i) => i.id === id && i.kind === "task");
      const latest = atTarget ?? reference.after ?? reference.before;
      row = { id, title: latest.title, status: latest.status, presentAtTarget: !!atTarget, latestRevision: after.revision, occurrences: emptyEvents(), references: [], omittedReferences: 0 };
      result.tasks.push(row);
    }
    for (const facet of reference.facets)
      row.occurrences[facet]++;
    if (row.references.length < DIGEST_LIMITS.references)
      row.references.push(reference);
    else {
      row.omittedReferences++;
      result.details.truncated = true;
    }
  }
}
function validateDigestSnapshot(value, source, plan, revision) {
  try {
    const p = value;
    if (!p || p.id !== plan || p.sourceId !== source || p.revision !== revision || !Number.isSafeInteger(revision) || revision < 1 || !Number.isSafeInteger(p.structuralRevision) || p.structuralRevision < 1 || p.structuralRevision > revision || !["active", "finished", "cancelled", "failed"].includes(p.lifecycle) || typeof p.reportedAt !== "string" || !Number.isFinite(Date.parse(p.reportedAt)) || new Date(p.reportedAt).toISOString() !== p.reportedAt || !Array.isArray(p.items) || p.items.length > LIMITS.planItems)
      return null;
    for (const i of p.items) {
      if (!i || !identifier2(i.id) || typeof i.title !== "string" || !i.title.trim() || i.title.length > 512 || !["task", "group"].includes(i.kind) || !["pending", "working", "blocked", "done", "skipped"].includes(i.status) || i.parentId !== undefined && !identifier2(i.parentId) || i.dependencies !== undefined && (!Array.isArray(i.dependencies) || i.dependencies.length > 16 || !i.dependencies.every(identifier2)))
        return null;
    }
    if (!validItemGraph(p.items))
      return null;
    return { id: p.id, sourceId: p.sourceId, revision, structuralRevision: p.structuralRevision, lifecycle: p.lifecycle, reportedAt: p.reportedAt, items: p.items.map((i) => ({ id: i.id, title: i.title, kind: i.kind, status: i.status, ...i.parentId !== undefined ? { parentId: i.parentId } : {}, ...i.dependencies ? { dependencies: [...i.dependencies] } : {} })) };
  } catch {
    return null;
  }
}
function capDigest(result) {
  while (Buffer.byteLength(JSON.stringify(result)) > DIGEST_LIMITS.responseBytes && result.tasks.length) {
    result.tasks.pop();
    result.details.truncated = true;
    result.details.omittedTasks = true;
    if (result.details.omittedTaskCount !== null)
      result.details.omittedTaskCount++;
  }
  return result;
}

// shared/plan-task-search.ts
var normalize = (s) => s.normalize("NFC").toLowerCase().normalize("NFC");
function searchTokens(q) {
  requireProgress(typeof q === "string" && Array.from(q).length <= SEARCH_LIMITS.queryPoints && !q.includes("\x00"));
  const tokens = queryTokens(q);
  requireProgress(tokens.length <= SEARCH_LIMITS.tokens);
  return tokens;
}
var queryTokens = (q) => normalize(q).trim().split(/\s+/u).filter(Boolean);
function searchMatches(tokens, title, id) {
  const t = normalize(title), key = normalize(id);
  return tokens.every((word) => t.includes(word) || key.includes(word));
}
var safe = (n, min = 0) => Number.isSafeInteger(n) && Number(n) >= min;
var hash2 = (v) => createHash2("sha256").update(JSON.stringify(v)).digest("hex");
var fields = (v, keys) => Object.keys(v).length === keys.length && Object.keys(v).every((k) => keys.includes(k));
function parseCursor(text) {
  requireProgress(typeof text === "string" && Buffer.byteLength(text) <= SEARCH_LIMITS.cursorBytes && /^[A-Za-z0-9_-]+$/.test(text));
  let c;
  try {
    c = JSON.parse(Buffer.from(text, "base64url").toString("utf8"));
  } catch {
    requireProgress(false);
  }
  requireProgress(c && fields(c, ["v", "identity", "fingerprint", "after", "pending", "gapped"]) && c.v === 1 && typeof c.identity === "string" && /^[a-f0-9]{64}$/.test(c.identity) && typeof c.fingerprint === "string" && /^[a-f0-9]{64}$/.test(c.fingerprint) && typeof c.gapped === "boolean");
  const key = (v) => v && fields(v, ["source", "plan"]) && identifier2(v.source) && identifier2(v.plan);
  requireProgress(c.after === null || key(c.after));
  const p = c.pending;
  requireProgress(p === null || p && fields(p, ["source", "plan", "revision", "cleanup", "member", "offset", "counted", "phase"]) && identifier2(p.source) && identifier2(p.plan) && safe(p.revision, 1) && safe(p.cleanup) && safe(p.member) && p.member <= p.revision && safe(p.offset) && p.offset <= 1000 && typeof p.counted === "boolean" && typeof p.phase === "string" && ["membership", "hits"].includes(p.phase) && (p.phase !== "membership" || p.offset === 0 && !p.counted));
  return c;
}
function searchIdentity(db, binding) {
  return { protocolVersion: 2, schemaVersion: 2, planTaskSearch: 1, storeId: String(db.prepare("SELECT store_id FROM meta WHERE singleton=1").get().store_id), sourceBinding: { ...binding } };
}
function cleanup(db, installed, source, plan) {
  const c = installed ? cleanupState(db, source, plan) : undefined;
  return { state: c?.state ?? "visible", revision: Number(c?.generation ?? 0) };
}
function validPlan(value, source, id, revision) {
  const p = value;
  if (!validateDigestSnapshot(value, source, id, revision) || typeof p.title !== "string" || !p.title.trim() || p.title.length > 256 || !identifier2(p.sessionId) || typeof p.directory !== "string" || p.directory.length > 4096 || p.directory.includes("\x00") || p.projectId !== undefined && (typeof p.projectId !== "string" || p.projectId.length > 4096) || !Array.isArray(p.links) || p.links.length > 64 || p.links.some((l) => !l || !identifier2(l.sessionId) || !Array.isArray(l.itemIds) || l.itemIds.length > 1000 || !l.itemIds.every(identifier2)))
    return null;
  return p;
}
function context2(p, item) {
  const byId = new Map(p.items.map((i) => [i.id, i]));
  const ancestors = [];
  let parent = item.parentId;
  while (parent) {
    const a = byId.get(parent);
    ancestors.unshift({ id: a.id, title: a.title });
    parent = a.parentId;
  }
  const omittedAncestors = Math.max(0, ancestors.length - SEARCH_LIMITS.ancestors);
  return { ancestors: omittedAncestors ? [ancestors[0], ...ancestors.slice(-(SEARCH_LIMITS.ancestors - 1))] : ancestors, omittedAncestors };
}
function searchWindow(db, binding, options = {}) {
  requireProgress(Object.keys(options).every((k) => ["q", "source", "session", "lifecycle", "status", "archived", "limit", "cursor"].includes(k)));
  const tokens = searchTokens(options.q ?? ""), limit = options.limit ?? 20, archived = options.archived ?? "exclude";
  requireProgress(Number.isInteger(limit) && limit > 0 && limit <= SEARCH_LIMITS.hits && ["exclude", "only"].includes(archived));
  for (const key of ["source", "session"])
    requireProgress(options[key] === undefined || identifier2(options[key]));
  requireProgress(options.lifecycle === undefined || ["active", "finished", "cancelled", "failed"].includes(options.lifecycle));
  requireProgress(options.status === undefined || ["pending", "working", "blocked", "done", "skipped"].includes(options.status));
  const identity = searchIdentity(db, binding), identityHash = hash2(identity), fingerprint = hash2([options.q ?? "", options.source ?? null, options.session ?? null, options.lifecycle ?? null, options.status ?? null, archived, limit]);
  const c = options.cursor === undefined ? { v: 1, identity: identityHash, fingerprint, after: null, pending: null, gapped: false } : parseCursor(options.cursor);
  requireProgress(c.identity === identityHash && c.fingerprint === fingerprint, "conflict");
  requireProgress(!options.source || (!c.after || c.after.source === options.source) && (!c.pending || c.pending.source === options.source));
  const installed = cleanupInstalled(db);
  const r = { ...identity, fingerprint, hits: [], counts: { matchedPlans: 0, matchingTasks: 0 }, nextCursor: null, exhausted: false, coverage: { kind: "recorded-current", asSearched: true, gapped: c.gapped, skippedRecords: 0, reasons: [] }, work: { planSlots: 0, inspectedItems: 0, membershipRows: 0, inputBytes: 0, outputHits: 0, outputBytes: 0 } };
  const gap = (reason) => {
    c.gapped = r.coverage.gapped = true;
    r.coverage.skippedRecords++;
    if (!r.coverage.reasons.includes(reason))
      r.coverage.reasons.push(reason);
  };
  const advance = (source, plan) => {
    c.after = { source, plan };
    c.pending = null;
  };
  let hitBytes = 0;
  while (r.work.planSlots < SEARCH_LIMITS.plans && r.hits.length < limit) {
    const pending = c.pending;
    const row = pending ? db.prepare("SELECT source,id,revision,length(CAST(snapshot AS BLOB)) AS bytes FROM plans WHERE source=? AND id=?").get(pending.source, pending.plan) : options.source ? db.prepare("SELECT source,id,revision,length(CAST(snapshot AS BLOB)) AS bytes FROM plans WHERE source=? AND id>? ORDER BY id LIMIT 1").get(options.source, c.after?.plan ?? "") : db.prepare("SELECT source,id,revision,length(CAST(snapshot AS BLOB)) AS bytes FROM plans WHERE (source,id)>(?,?) ORDER BY source,id LIMIT 1").get(c.after?.source ?? "", c.after?.plan ?? "");
    r.work.planSlots++;
    if (!row) {
      requireProgress(!pending, "conflict");
      r.exhausted = true;
      break;
    }
    const source = String(row.source), id = String(row.id), revision = Number(row.revision), state = cleanup(db, installed, source, id);
    if (pending)
      requireProgress(pending.revision === revision && pending.cleanup === state.revision && state.state !== "deleted", "conflict");
    requireProgress(identifier2(source) && identifier2(id), "corrupt");
    if (!safe(revision, 1)) {
      gap("invalid-snapshot");
      advance(source, id);
      continue;
    }
    if (state.state === "deleted" || state.state === "archived" !== (archived === "only")) {
      advance(source, id);
      continue;
    }
    const bytes = Number(row.bytes);
    if (bytes > SEARCH_LIMITS.inputBytes) {
      gap("oversized-snapshot");
      advance(source, id);
      continue;
    }
    if (r.work.inputBytes + bytes > SEARCH_LIMITS.inputBytes)
      break;
    const text = db.prepare("SELECT snapshot FROM plans WHERE source=? AND id=?").get(source, id).snapshot;
    r.work.inputBytes += bytes;
    let p = null;
    try {
      p = validPlan(JSON.parse(String(text)), source, id, revision);
    } catch {}
    if (!p) {
      gap("invalid-snapshot");
      advance(source, id);
      continue;
    }
    r.work.inspectedItems += p.items.length;
    if (options.lifecycle && options.lifecycle !== p.lifecycle) {
      advance(source, id);
      continue;
    }
    const pos = pending ?? { source, plan: id, revision, cleanup: state.revision, member: 0, offset: 0, counted: false, phase: "membership" };
    if (options.session && pos.phase === "membership" && p.sessionId !== options.session && !p.links.some((l) => l.sessionId === options.session)) {
      let member = false, finished = false, invalid = false;
      while (r.work.membershipRows < SEARCH_LIMITS.membershipRows) {
        const m = db.prepare("SELECT revision,length(CAST(payload AS BLOB)) AS bytes FROM contributions WHERE source=? AND plan=? AND revision>? AND revision<=? ORDER BY revision LIMIT 1").get(source, id, pos.member, revision);
        if (!m) {
          finished = true;
          break;
        }
        r.work.membershipRows++;
        const size = Number(m.bytes);
        if (size + bytes > SEARCH_LIMITS.inputBytes) {
          gap("oversized-membership");
          invalid = true;
          break;
        }
        if (r.work.inputBytes + size > SEARCH_LIMITS.inputBytes)
          break;
        const payload = db.prepare("SELECT payload FROM contributions WHERE source=? AND plan=? AND revision=?").get(source, id, m.revision).payload;
        r.work.inputBytes += size;
        let v;
        try {
          v = JSON.parse(String(payload));
        } catch {}
        if (!v || v.revision !== m.revision || !identifier2(v.attributedSessionId)) {
          gap("invalid-membership");
          invalid = true;
          break;
        }
        pos.member = Number(m.revision);
        if (v.attributedSessionId === options.session) {
          member = true;
          break;
        }
      }
      if (invalid || finished && !member) {
        advance(source, id);
        continue;
      }
      if (!member) {
        c.pending = pos;
        break;
      }
    }
    pos.phase = "hits";
    const planMatched = searchMatches(tokens, p.title, p.id);
    const matches = p.items.filter((i) => i.kind === "task" && (!options.status || i.status === options.status) && searchMatches(tokens, i.title, i.id));
    if (!matches.length && (!planMatched || options.status)) {
      advance(source, id);
      continue;
    }
    const tasks = matches.length ? matches : [null];
    const sourceVerified = Boolean(db.prepare("SELECT verified FROM sources WHERE id=?").get(source)?.verified);
    const plan = { id, sourceId: source, title: p.title, sessionId: p.sessionId, revision, structuralRevision: p.structuralRevision, lifecycle: p.lifecycle, reportedAt: p.reportedAt, directory: p.directory, ...p.projectId === undefined ? {} : { projectId: p.projectId }, counts: countItems(p.items), cleanup: state, sourceVerified };
    requireProgress(pos.offset < tasks.length);
    while (pos.offset < tasks.length && r.hits.length < limit) {
      const task = tasks[pos.offset];
      const hit = { plan, planMatched, task: task ? { id: task.id, title: task.title, status: task.status } : null, ...task ? context2(p, task) : { ancestors: [], omittedAncestors: 0 }, continued: pos.counted, classified: pos.counted ? null : { matchedPlans: 1, matchingTasks: matches.length } };
      const size = Buffer.byteLength(JSON.stringify(hit)) + 1;
      if (hitBytes + size > SEARCH_LIMITS.responseBytes - 16 * 1024)
        break;
      if (!pos.counted) {
        r.counts.matchedPlans++;
        r.counts.matchingTasks += matches.length;
        pos.counted = true;
      }
      hitBytes += size;
      r.hits.push(hit);
      pos.offset++;
    }
    if (pos.offset < tasks.length) {
      c.pending = pos;
      break;
    }
    advance(source, id);
  }
  r.nextCursor = r.exhausted ? null : Buffer.from(JSON.stringify(c)).toString("base64url");
  requireProgress(r.nextCursor === null || Buffer.byteLength(r.nextCursor) <= SEARCH_LIMITS.cursorBytes);
  r.work.outputHits = r.hits.length;
  for (let n = 0;n < 3; n++)
    r.work.outputBytes = Buffer.byteLength(JSON.stringify(r));
  requireProgress(r.work.outputBytes <= SEARCH_LIMITS.responseBytes);
  return r;
}
function searchState(db, binding, storeId, keys) {
  requireProgress(identifier2(storeId) && Array.isArray(keys) && keys.length > 0 && keys.length <= SEARCH_LIMITS.stateKeys && keys.every((k) => k && fields(k, ["source", "plan"]) && identifier2(k.source) && identifier2(k.plan)));
  requireProgress(new Set(keys.map((k) => JSON.stringify([k.source, k.plan]))).size === keys.length);
  const identity = searchIdentity(db, binding);
  requireProgress(identity.storeId === storeId, "conflict");
  const installed = cleanupInstalled(db);
  const captureEnabled = Boolean(db.prepare("SELECT enabled FROM meta WHERE singleton=1").get().enabled);
  return { ...identity, captureEnabled, data: keys.map((k) => {
    const row = db.prepare("SELECT revision FROM plans WHERE source=? AND id=?").get(k.source, k.plan), state = cleanup(db, installed, k.source, k.plan);
    requireProgress(!row || safe(row.revision, 1), "corrupt");
    return { ...k, exists: !!row && state.state !== "deleted", revision: row ? Number(row.revision) : null, cleanup: state };
  }) };
}

// shared/open-plan-scan.ts
var LIFECYCLE_BYTES = 8 * 1024 * 1024;
var HEAD_CHARACTERS = 2048;
var TAIL_BYTES = 2048;
var TEXT = String.raw`"(?:[^"\\]|\\.)*"`;
var HEAD = new RegExp(String.raw`^\{"id":(${TEXT}),"sourceId":(${TEXT}),"title":${TEXT},"sessionId":${TEXT},"revision":(\d+),"structuralRevision":(\d+),"lifecycle":"(active|finished|cancelled|failed)",`);
var LAST_FIELD = ',"document":{"';
function readHead(head, source, id, revision) {
  const m = HEAD.exec(head);
  return m && m[1] === JSON.stringify(id) && m[2] === JSON.stringify(source) && m[3] === String(revision) ? { structure: Number(m[4]), lifecycle: m[5] } : null;
}
function endsWhole(tail) {
  const at = tail.indexOf(LAST_FIELD);
  if (at < 0)
    return false;
  try {
    JSON.parse(`{${tail.slice(at + 1)}`);
    return true;
  } catch {
    return false;
  }
}
function openPlanScan(db, source, cleanupInstalled) {
  const row = (bound) => db.prepare(`SELECT p.id, p.revision, octet_length(p.snapshot) AS bytes,
      ${cleanupInstalled ? "EXISTS(SELECT 1 FROM cleanup_state c WHERE c.source=p.source AND c.plan=p.id AND c.state<>'visible')" : "0"} AS hidden,
      CASE WHEN octet_length(p.snapshot)<=${LIFECYCLE_BYTES} THEN substr(p.snapshot,1,${HEAD_CHARACTERS}) END AS head,
      CASE WHEN octet_length(p.snapshot)<=${LIFECYCLE_BYTES} THEN CAST(substr(CAST(p.snapshot AS BLOB),-${TAIL_BYTES}) AS TEXT) END AS tail
    FROM plans p WHERE p.source=? ${bound} ORDER BY p.id LIMIT 1`);
  const first = row(""), next = row("AND p.id>?");
  const whole = db.prepare(`SELECT CASE WHEN NOT json_valid(snapshot) THEN 0
      WHEN json_extract(snapshot,'$.lifecycle') IN ('finished','cancelled','failed') THEN 1
      ELSE 0 END AS closed FROM plans WHERE source=? AND id=?`);
  return (after) => {
    const r = after === null ? first.get(source) : next.get(source, after);
    if (!r)
      return;
    const plan = (closed) => ({ id: r.id, revision: r.revision, bytes: r.bytes, closed });
    if (typeof r.id !== "string")
      return plan(false);
    if (r.hidden === 1)
      return plan(true);
    if (typeof r.head !== "string" || typeof r.tail !== "string")
      return plan(false);
    const lifecycle = readHead(r.head, source, r.id, r.revision)?.lifecycle;
    if (lifecycle === "active")
      return plan(false);
    if (lifecycle && endsWhole(r.tail))
      return plan(true);
    return plan(whole.get(source, r.id)?.closed === 1);
  };
}

// shared/progress-resume.ts
var RESUME_LIMITS = { candidates: 3, assignments: 20, planSlots: 64, snapshotBytes: 1048576, inputBytes: 8388608, scanMs: 100 };
function validPlan2(value, source, id, revision) {
  const p = value;
  requireProgress(validateDigestSnapshot(value, source, id, revision), "corrupt");
  requireProgress(typeof p.title === "string" && !!p.title.trim() && p.title.length <= 256 && !p.title.includes("\x00") && identifier2(p.sessionId), "corrupt");
  requireProgress(Array.isArray(p.links) && p.links.length <= 64, "corrupt");
  const sessions = new Set, assigned = new Map;
  const items = new Map(p.items.map((i) => [i.id, i]));
  for (const link of p.links) {
    requireProgress(link && identifier2(link.sessionId) && !sessions.has(link.sessionId) && link.sessionId !== p.sessionId && Array.isArray(link.itemIds) && link.itemIds.length <= 1000, "corrupt");
    sessions.add(link.sessionId);
    for (const id of link.itemIds) {
      requireProgress(identifier2(id) && !assigned.has(id) && items.get(id)?.kind === "task" && items.get(id)?.assigneeSessionId === link.sessionId, "corrupt");
      assigned.set(id, link.sessionId);
    }
  }
  for (const item of p.items)
    if (item.assigneeSessionId !== undefined) {
      requireProgress(identifier2(item.assigneeSessionId) && item.kind === "task" && assigned.get(item.id) === item.assigneeSessionId, "corrupt");
    }
  return p;
}
function resumeSelection(db, binding, r, now = () => performance.now()) {
  if (!identifier2(r.storeId) || !identifier2(r.sourceId) || !identifier2(r.sessionId) || binding.sourceId !== r.sourceId || !binding.verified || !Array.isArray(r.ancestry) || r.ancestry.length > 32 || !r.ancestry.every(identifier2) || new Set([r.sessionId, ...r.ancestry]).size !== r.ancestry.length + 1 || (r.parentId === null ? r.ancestry.length !== 0 : !identifier2(r.parentId) || r.ancestry[0] !== r.parentId))
    return null;
  const meta = db.prepare("SELECT store_id,enabled FROM meta WHERE singleton=1").get();
  const source = db.prepare("SELECT verified FROM sources WHERE id=?").get(r.sourceId);
  requireProgress(meta && identifier2(meta.store_id) && (meta.enabled === 0 || meta.enabled === 1), "corrupt");
  if (meta.store_id !== r.storeId || meta.enabled !== 1 || source?.verified !== 1)
    return null;
  requireProgress(Number(db.prepare("PRAGMA busy_timeout").get().timeout) <= 1000, "binding");
  const installed = cleanupInstalled(db);
  const result = { storeId: r.storeId, sourceId: r.sourceId, sessionId: r.sessionId, candidates: [], omitted: false, incomplete: false, limit: null, work: { planSlots: 0, snapshots: 0, inputBytes: 0 } };
  const start = now();
  let last = start;
  requireProgress(Number.isFinite(start), "invalid");
  const expired = () => {
    const t = now();
    requireProgress(Number.isFinite(t) && t >= last, "invalid");
    last = t;
    return t - start >= RESUME_LIMITS.scanMs;
  };
  const stop = (limit) => {
    result.incomplete = true;
    result.limit = limit;
    return result;
  };
  const next = openPlanScan(db, r.sourceId, installed);
  const body = db.prepare("SELECT CASE WHEN octet_length(snapshot)<=? THEN snapshot END AS snapshot FROM plans WHERE source=? AND id=?");
  let after = null;
  while (result.work.planSlots < RESUME_LIMITS.planSlots) {
    if (expired())
      return stop("time");
    const row = next(after);
    if (row?.closed) {
      after = String(row.id);
      continue;
    }
    result.work.planSlots++;
    if (!row)
      return result;
    requireProgress(identifier2(row.id) && Number.isSafeInteger(row.revision) && Number(row.revision) > 0 && Number.isSafeInteger(row.bytes) && Number(row.bytes) > 0, "corrupt");
    after = row.id;
    requireProgress(Number(row.bytes) <= RESUME_LIMITS.snapshotBytes, "corrupt");
    if (Number(row.bytes) > RESUME_LIMITS.inputBytes - result.work.inputBytes)
      return stop("bytes");
    const text = body.get(Math.min(RESUME_LIMITS.snapshotBytes, RESUME_LIMITS.inputBytes - result.work.inputBytes), r.sourceId, row.id)?.snapshot;
    result.work.inputBytes += Number(row.bytes);
    result.work.snapshots++;
    let value;
    try {
      value = JSON.parse(String(text));
    } catch {
      throw new ProgressError("corrupt");
    }
    const p = validPlan2(value, r.sourceId, row.id, Number(row.revision));
    const cleanup = installed ? db.prepare("SELECT state,generation FROM cleanup_state WHERE source=? AND plan=?").get(r.sourceId, row.id) : undefined;
    if (cleanup)
      requireProgress(cleanup.state === "visible" && Number.isSafeInteger(cleanup.generation) && Number(cleanup.generation) > 0, "corrupt");
    if (expired())
      return stop("time");
    if (p.lifecycle !== "active")
      continue;
    const pointer = { sourceId: r.sourceId, plan: p.id, title: p.title, revision: p.revision };
    let candidate;
    if (r.parentId === null) {
      if (p.sessionId !== r.sessionId)
        continue;
      candidate = { ...pointer, scope: "coordinator" };
    } else {
      const link = p.links.find((l) => l.sessionId === r.sessionId);
      if (!r.ancestry.includes(p.sessionId) || !link?.itemIds.length)
        continue;
      if (link.itemIds.length > RESUME_LIMITS.assignments) {
        result.omitted = true;
        continue;
      }
      candidate = { ...pointer, scope: "assigned", itemIds: [...link.itemIds] };
    }
    if (result.candidates.length === RESUME_LIMITS.candidates) {
      result.omitted = true;
      return stop("candidates");
    }
    result.candidates.push(candidate);
  }
  return stop("slots");
}

// shared/receipt-index.ts
var name = "receipts_source_oid";
function receiptIndexInstalled(db) {
  const objects = db.prepare("SELECT type,name,tbl_name FROM main.sqlite_master WHERE name=? COLLATE NOCASE").all(name);
  if (!objects.length)
    return false;
  requireProgress(objects.length === 1 && objects[0].type === "index" && objects[0].name === name && objects[0].tbl_name === "receipts", "schema");
  const index = db.prepare("PRAGMA main.index_list('receipts')").all().find((r) => r.name === name);
  requireProgress(index?.unique === 0 && index.partial === 0 && index.origin === "c", "schema");
  const keys = db.prepare("PRAGMA main.index_xinfo('receipts_source_oid')").all().filter((r) => r.key === 1);
  requireProgress(keys.length === 2 && keys.every((key, i) => key.seqno === i && Number(key.cid) >= 0 && key.name === ["source", "oid"][i] && key.desc === 0 && key.coll === "BINARY"), "schema");
  return true;
}
function installReceiptIndex(db) {
  if (receiptIndexInstalled(db))
    return;
  db.exec("CREATE INDEX receipts_source_oid ON receipts(source, oid)");
  receiptIndexInstalled(db);
}

// shared/canonical.ts
import { createHash as createHash3 } from "node:crypto";
function canonical(value) {
  if (Array.isArray(value))
    return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  return JSON.stringify(value);
}
function digest(value) {
  return createHash3("sha256").update(value).digest("hex");
}

// shared/delegation-validation.ts
import { createHash as createHash5 } from "node:crypto";

// shared/assignment-binding.ts
function currentBinding(value, plan, itemId) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return false;
  const b = value;
  const item = plan.items.find((i) => i.id === itemId);
  const time = (s) => typeof s === "string" && Number.isFinite(Date.parse(s)) && new Date(s).toISOString() === s;
  return Object.keys(b).every((k) => ["coordinatorSessionId", "childSessionId", "planId", "itemId", "tool", "messageId", "callId", "observedAt", "boundAt", "boundRevision", "validAtRevision"].includes(k)) && b.coordinatorSessionId === plan.sessionId && b.planId === plan.id && b.itemId === itemId && b.tool === "subagent" && identifier2(b.childSessionId) && identifier2(b.messageId) && identifier2(b.callId) && time(b.observedAt) && time(b.boundAt) && Number.isSafeInteger(b.boundRevision) && b.boundRevision > 0 && b.boundRevision <= plan.revision && b.validAtRevision === plan.revision && item?.kind === "task" && item.assigneeSessionId === b.childSessionId && plan.links.some((l) => l.sessionId === b.childSessionId && l.itemIds.includes(itemId));
}

// shared/labelled-intents.ts
var LIVE_DELEGATION_LIMIT = 128;
var definitions2 = {
  delegation_labels: `CREATE TABLE delegation_labels(source TEXT NOT NULL,parent TEXT NOT NULL,label TEXT NOT NULL,plan TEXT NOT NULL,oid TEXT NOT NULL,generation INTEGER NOT NULL,dispatch TEXT UNIQUE,cleanup_rev INTEGER NOT NULL,payload TEXT NOT NULL CHECK(json_valid(payload) AND length(CAST(payload AS BLOB))<=16384),PRIMARY KEY(source,parent,label))`,
  delegation_labels_legacy: `CREATE TRIGGER delegation_labels_legacy BEFORE INSERT ON runs_intents WHEN EXISTS(SELECT 1 FROM delegation_labels WHERE source=NEW.source AND parent=NEW.parent) OR (SELECT (SELECT count(*) FROM runs_intents)+(SELECT count(*) FROM delegation_labels))>=${LIVE_DELEGATION_LIMIT} BEGIN SELECT RAISE(ABORT,'delegation-label-conflict'); END`,
  delegation_labels_capture: `CREATE TRIGGER delegation_labels_capture AFTER UPDATE OF enabled ON meta WHEN NEW.enabled!=OLD.enabled BEGIN DELETE FROM delegation_labels; END`,
  delegation_labels_close: `CREATE TRIGGER delegation_labels_close AFTER UPDATE ON plans WHEN json_extract(NEW.snapshot,'$.lifecycle')!='active' BEGIN
    UPDATE receipts SET receipt=json_set(receipt,'$.labelledDelegation.state','retired','$.labelledDelegation.reason','closed') WHERE source=NEW.source AND plan=NEW.id AND oid IN(SELECT oid FROM delegation_labels WHERE source=NEW.source AND plan=NEW.id);
    DELETE FROM delegation_labels WHERE source=NEW.source AND plan=NEW.id; END`,
  delegation_labels_delete: `CREATE TRIGGER delegation_labels_delete AFTER DELETE ON plans BEGIN DELETE FROM delegation_labels WHERE source=OLD.source AND plan=OLD.id; END`,
  delegation_labels_run_delete: `CREATE TRIGGER delegation_labels_run_delete AFTER DELETE ON runs_rows WHEN EXISTS(SELECT 1 FROM delegation_labels WHERE dispatch=OLD.id) BEGIN DELETE FROM delegation_labels WHERE dispatch=OLD.id; END`,
  delegation_labels_run_settle: `CREATE TRIGGER delegation_labels_run_settle AFTER UPDATE OF payload ON runs_rows WHEN json_extract(OLD.payload,'$.ran.dispatchState')='pending' AND json_extract(NEW.payload,'$.ran.dispatchState')!='pending' BEGIN DELETE FROM delegation_labels WHERE dispatch=NEW.id; END`,
  delegation_labels_dispatch: `CREATE INDEX delegation_labels_dispatch ON receipts(source,json_extract(receipt,'$.labelledDelegation.dispatchId')) WHERE json_type(receipt,'$.labelledDelegation.dispatchId')='text'`
};
var cleanupGuards = {
  delegation_labels_archive_insert: `CREATE TRIGGER delegation_labels_archive_insert AFTER INSERT ON cleanup_state WHEN NEW.state!='visible' BEGIN DELETE FROM delegation_labels WHERE source=NEW.source AND plan=NEW.plan; END`,
  delegation_labels_archive_update: `CREATE TRIGGER delegation_labels_archive_update AFTER UPDATE ON cleanup_state WHEN NEW.state!='visible' BEGIN DELETE FROM delegation_labels WHERE source=NEW.source AND plan=NEW.plan; END`
};
var normalize2 = (sql) => sql.trim().replace(/\s+/g, " ");
function labelledIntentsInstalled(db) {
  const rows = db.prepare("SELECT name,sql FROM sqlite_master WHERE name='delegation_labels' OR name GLOB 'delegation_labels_*'").all();
  if (!rows.length)
    return false;
  const expected = { ...definitions2, ...rows.length > Object.keys(definitions2).length ? cleanupGuards : {} };
  requireProgress(rows.length === Object.keys(expected).length && rows.every((r) => typeof r.name === "string" && Object.hasOwn(expected, r.name) && normalize2(String(r.sql)) === normalize2(expected[r.name])), "schema");
  return true;
}
function installLabelledCleanupGuards(db) {
  if (!labelledIntentsInstalled(db) || !db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='cleanup_state'").get())
    return;
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='delegation_labels_archive_insert'").get())
    for (const sql of Object.values(cleanupGuards))
      db.exec(sql);
}
function installLabelledIntents(db) {
  if (!labelledIntentsInstalled(db))
    for (const sql of Object.values(definitions2))
      db.exec(sql);
  installLabelledCleanupGuards(db);
}
function dispatchLabel(description) {
  if (typeof description !== "string")
    return null;
  return /^\[ap:([A-Za-z0-9][A-Za-z0-9_.:-]{0,79})\](?: |(?![\s\S]))/.exec(description.slice(0, 86))?.[1] ?? null;
}

// shared/run-contract.ts
var integer3 = (v) => Number.isSafeInteger(v) && Number(v) >= 0;
var obj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
var timestamp = (v) => integer3(v) && v <= 8640000000000000;
var RUN_LIMITS = Object.freeze({ parent: 1024, total: 16384, candidates: 256, candidateAdoptionMs: 300000, observationEpochs: 32, jobs: 64, claims: 256, intents: LIVE_DELEGATION_LIMIT, page: 50, dtoBytes: 4096, responseBytes: 262144, queryBytes: 16384, cursorBytes: 4096, traversal: 2000, depth: 32, calls: 64, elapsedMs: 1e4 });
// shared/run-schema.ts
var versionOne = {
  runs_format: "CREATE TABLE runs_format(singleton INTEGER PRIMARY KEY CHECK(singleton=1), version INTEGER NOT NULL CHECK(version=1), revision INTEGER NOT NULL, generation INTEGER NOT NULL, loss INTEGER NOT NULL CHECK(loss IN(0,1)))",
  runs_observation_epoch: "CREATE TABLE runs_observation_epoch(singleton INTEGER PRIMARY KEY CHECK(singleton=1), epoch INTEGER NOT NULL, invalid_through INTEGER NOT NULL)",
  runs_rows: "CREATE TABLE runs_rows(id TEXT PRIMARY KEY, source TEXT NOT NULL, parent TEXT NOT NULL, child TEXT, message TEXT, call TEXT, generation INTEGER NOT NULL, terminal INTEGER NOT NULL CHECK(terminal IN(0,1)), at INTEGER NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload) AND length(CAST(payload AS BLOB))<=4096), UNIQUE(source,parent,message,call))",
  runs_parent: "CREATE INDEX runs_parent ON runs_rows(source,parent,at)",
  runs_child: "CREATE INDEX runs_child ON runs_rows(source,child,at)",
  runs_candidates: "CREATE TABLE runs_candidates(source TEXT NOT NULL, child TEXT NOT NULL, generation INTEGER NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload) AND length(CAST(payload AS BLOB))<=4096), PRIMARY KEY(source,child))",
  runs_jobs: "CREATE TABLE runs_jobs(source TEXT NOT NULL, root TEXT NOT NULL, request_id TEXT NOT NULL, generation INTEGER NOT NULL, state TEXT NOT NULL CHECK(state IN('pending','running','complete','partial','failed')), claim TEXT, token TEXT, reason TEXT, PRIMARY KEY(source,root))",
  runs_intents: "CREATE TABLE runs_intents(source TEXT NOT NULL, parent TEXT NOT NULL, plan TEXT NOT NULL, oid TEXT NOT NULL, generation INTEGER NOT NULL, dispatch TEXT, payload TEXT NOT NULL CHECK(json_valid(payload) AND length(CAST(payload AS BLOB))<=16384), PRIMARY KEY(source,parent))",
  runs_claims: "CREATE TABLE runs_claims(source TEXT NOT NULL, child TEXT NOT NULL, execution INTEGER NOT NULL, oid TEXT NOT NULL, hash TEXT NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload) AND length(CAST(payload AS BLOB))<=2048), PRIMARY KEY(source,child,execution), UNIQUE(source,child,oid))",
  runs_retired: "CREATE TABLE runs_retired(source TEXT NOT NULL, child TEXT NOT NULL, execution INTEGER NOT NULL, oid TEXT NOT NULL, hash TEXT NOT NULL, PRIMARY KEY(source,child,oid))",
  runs_recovery_work: "CREATE TABLE runs_recovery_work(source TEXT NOT NULL, root TEXT NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload) AND length(CAST(payload AS BLOB))<=4194304), PRIMARY KEY(source,root))",
  runs_recovery_lease: "CREATE TABLE runs_recovery_lease(source TEXT NOT NULL, location TEXT NOT NULL, producer TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(source,location))",
  runs_capture_epoch: `CREATE TRIGGER runs_capture_epoch AFTER UPDATE OF enabled ON meta WHEN NEW.enabled != OLD.enabled BEGIN UPDATE runs_format SET generation=generation+1,revision=revision+1 WHERE singleton=1; UPDATE runs_observation_epoch SET invalid_through=epoch,epoch=epoch+1 WHERE singleton=1; UPDATE runs_jobs SET state='failed',claim=NULL,token=lower(hex(randomblob(16))),reason='capture-disabled' WHERE state IN('pending','running'); DELETE FROM runs_candidates; UPDATE receipts SET receipt=json_set(receipt,'$.delegation.state','retired','$.delegation.reason','capture-disabled') WHERE EXISTS(SELECT 1 FROM runs_intents i WHERE i.source=receipts.source AND i.plan=receipts.plan AND i.oid=receipts.oid); DELETE FROM runs_intents; END`,
  runs_plan_delete: "CREATE TRIGGER runs_plan_delete AFTER DELETE ON plans BEGIN UPDATE runs_rows SET payload=json_set(payload,'$.planContext',json('null'),'$.accepted',json('null')) WHERE source=OLD.source AND (json_extract(payload,'$.planContext.plan')=OLD.id OR json_extract(payload,'$.accepted.plan')=OLD.id); UPDATE runs_format SET revision=revision+1 WHERE singleton=1; END",
  runs_intent_delete: "CREATE TRIGGER runs_intent_delete BEFORE DELETE ON plans BEGIN DELETE FROM runs_intents WHERE source=OLD.source AND plan=OLD.id; END",
  runs_intent_close: "CREATE TRIGGER runs_intent_close AFTER UPDATE ON plans WHEN json_extract(NEW.snapshot,'$.lifecycle')!='active' BEGIN UPDATE receipts SET receipt=json_set(receipt,'$.delegation.state','retired','$.delegation.reason','closed') WHERE source=NEW.source AND plan=NEW.id AND oid IN(SELECT oid FROM runs_intents WHERE source=NEW.source AND plan=NEW.id); DELETE FROM runs_intents WHERE source=NEW.source AND plan=NEW.id; END",
  runs_progress_change: "CREATE TRIGGER runs_progress_change AFTER UPDATE ON plans BEGIN UPDATE runs_format SET revision=revision+1 WHERE singleton=1; END"
};
var normalized2 = (s) => s.trim().replace(/\s+/g, " ");
var definitions3 = { ...versionOne, runs_format: "CREATE TABLE runs_format(singleton INTEGER PRIMARY KEY CHECK(singleton=1), version INTEGER NOT NULL CHECK(version=2), revision INTEGER NOT NULL, generation INTEGER NOT NULL, loss INTEGER NOT NULL CHECK(loss IN(0,1)), last_loss_at INTEGER, loss_sequence INTEGER NOT NULL, dismissed_loss_sequence INTEGER NOT NULL)" };
var epochless = { ...versionOne };
delete epochless.runs_observation_epoch;
epochless.runs_capture_epoch = epochless.runs_capture_epoch.replace(" UPDATE runs_observation_epoch SET invalid_through=epoch,epoch=epoch+1 WHERE singleton=1;", "");
function validateRuns(db, expected, version, epochs = true) {
  const rows = db.prepare("SELECT name,sql FROM sqlite_master WHERE name GLOB 'runs_*'").all();
  requireProgress(rows.length === Object.keys(expected).length, "schema");
  for (const r of rows)
    requireProgress(typeof r.name === "string" && expected[r.name] !== undefined && normalized2(String(r.sql)) === normalized2(expected[r.name]), "schema");
  const f = db.prepare("SELECT * FROM runs_format").all();
  requireProgress(f.length === 1 && f[0].singleton === 1 && f[0].version === version && integer3(f[0].revision) && integer3(f[0].generation) && [0, 1].includes(Number(f[0].loss)), "schema");
  const r = f[0];
  if (version === 2)
    requireProgress(integer3(r.loss_sequence) && integer3(r.dismissed_loss_sequence) && r.dismissed_loss_sequence <= r.loss_sequence && (r.loss_sequence === 0 ? r.last_loss_at === null && r.dismissed_loss_sequence === 0 : r.loss === 1 && timestamp(r.last_loss_at)), "schema");
  if (epochs) {
    const e = db.prepare("SELECT * FROM runs_observation_epoch").all();
    requireProgress(e.length === 1 && e[0].singleton === 1 && integer3(e[0].epoch) && integer3(e[0].invalid_through) && e[0].invalid_through <= e[0].epoch, "schema");
  }
  return r;
}
function runFormat(db) {
  const rows = db.prepare("SELECT name,sql FROM sqlite_master WHERE name GLOB 'runs_*'").all();
  if (!rows.length)
    return null;
  const format = rows.find((r) => r.name === "runs_format");
  const version = normalized2(String(format?.sql)) === normalized2(versionOne.runs_format) ? 1 : 2;
  validateRuns(db, version === 1 ? versionOne : definitions3, version);
  return version;
}
function runsInstalled(db) {
  return runFormat(db) !== null;
}
function runStorageCompatibility(db) {
  const installed = db.prepare("SELECT name FROM sqlite_master WHERE name GLOB 'runs_*'").all();
  if (!installed.length)
    return "absent";
  if (!installed.some((r) => r.name === "runs_observation_epoch")) {
    validateMigrationInput(db, true);
    return "activation-required";
  }
  return runFormat(db) === 2 ? "current" : "previous";
}
function validateMigrationInput(db, oldEpochless) {
  const f = validateRuns(db, oldEpochless ? epochless : versionOne, 1, !oldEpochless);
  requireProgress(Number(f.revision) < Number.MAX_SAFE_INTEGER, "schema");
  return f;
}
function installRuns(db) {
  const installed = db.prepare("SELECT name,sql FROM sqlite_master WHERE name GLOB 'runs_*'").all();
  if (installed.length) {
    const oldEpochless = !installed.some((r) => r.name === "runs_observation_epoch");
    const version = oldEpochless ? 1 : runFormat(db);
    if (version === 2)
      return;
    const f = validateMigrationInput(db, oldEpochless);
    if (oldEpochless) {
      db.exec(definitions3.runs_observation_epoch);
      db.exec("INSERT INTO runs_observation_epoch VALUES(1,0,0)");
    }
    const triggers = ["runs_capture_epoch", "runs_plan_delete", "runs_progress_change"];
    for (const name of triggers)
      db.exec(`DROP TRIGGER ${name}`);
    db.exec("DROP TABLE runs_format");
    db.exec(definitions3.runs_format);
    db.prepare("INSERT INTO runs_format VALUES(1,2,?,?,?,NULL,0,0)").run(Number(f.revision) + 1, f.generation, f.loss);
    for (const name of triggers)
      db.exec(definitions3[name]);
    validateRuns(db, definitions3, 2);
    return;
  }
  for (const sql of Object.values(definitions3))
    db.exec(sql);
  db.exec("INSERT INTO runs_format VALUES(1,2,0,0,0,NULL,0,0)");
  db.exec("INSERT INTO runs_observation_epoch VALUES(1,0,0)");
  validateRuns(db, definitions3, 2);
}
function runControl(db) {
  requireProgress(runFormat(db) === 2, "schema");
  const r = db.prepare("SELECT enabled,generation FROM meta JOIN runs_format USING(singleton)").get();
  return { enabled: r.enabled === 1, generation: Number(r.generation) };
}
function bump(db) {
  db.exec("UPDATE runs_format SET revision=revision+1 WHERE singleton=1");
}
function loss(db) {
  const now = Date.now(), f = db.prepare("SELECT loss_sequence,revision FROM runs_format WHERE singleton=1").get();
  requireProgress(timestamp(now) && integer3(f.loss_sequence) && f.loss_sequence < Number.MAX_SAFE_INTEGER && integer3(f.revision) && f.revision < Number.MAX_SAFE_INTEGER, "schema");
  db.prepare("UPDATE runs_format SET loss=1,last_loss_at=?,loss_sequence=loss_sequence+1,revision=revision+1 WHERE singleton=1").run(now);
}
function observationEpoch(db) {
  return Number(db.prepare("SELECT epoch FROM runs_observation_epoch WHERE singleton=1").get().epoch);
}
function observationInterrupted(db, epoch) {
  return epoch <= Number(db.prepare("SELECT invalid_through FROM runs_observation_epoch WHERE singleton=1").get().invalid_through);
}
function beginObservation(db) {
  runControl(db);
  db.exec("UPDATE runs_observation_epoch SET epoch=epoch+1 WHERE singleton=1");
  bump(db);
  return observationEpoch(db);
}
function runCaptureUnavailable(db) {
  if (runsInstalled(db)) {
    runControl(db);
    db.exec("UPDATE runs_observation_epoch SET invalid_through=epoch,epoch=epoch+1 WHERE singleton=1");
    loss(db);
  }
}
// shared/run-rows.ts
import { createHash as createHash4 } from "node:crypto";
function claimValue(value) {
  requireProgress(obj(value) && Object.keys(value).length === 6 && Object.keys(value).every((k) => ["oid", "outcome", "summary", "reportedAt", "sessionId", "association"].includes(k)) && identifier2(value.oid) && identifier2(value.sessionId) && ["done", "partial", "blocked"].includes(value.outcome) && typeof value.summary === "string" && value.summary.trim().length > 0 && value.summary.length <= 200 && !/[\u0000\r\n\u2028\u2029]/.test(value.summary) && integer3(value.reportedAt) && ["execution", "session-only"].includes(value.association), "corrupt");
  return { oid: value.oid, outcome: value.outcome, summary: value.summary, reportedAt: value.reportedAt, sessionId: value.sessionId, association: value.association };
}
function startEvent(value) {
  requireProgress(Array.isArray(value) && value.length === 2 && identifier2(value[0]) && integer3(value[1]), "corrupt");
  return value;
}
function epochList(value) {
  requireProgress(Array.isArray(value) && value.length <= RUN_LIMITS.observationEpochs && value.every(integer3) && new Set(value).size === value.length, "corrupt");
  return value;
}
function factContinuity(startEpochs, factEpochs, startSequence, factSequence) {
  return factEpochs.some((epoch) => startEpochs.includes(epoch)) || startSequence !== undefined && factSequence === startSequence + 1;
}
function stagedClaim(value) {
  const { _epochs, ...claim } = JSON.parse(value);
  return { claim: claimValue(claim), epochs: _epochs === undefined ? [] : epochList(_epochs) };
}
function claimEpochs(db, r) {
  const value = db.prepare("SELECT json_extract(payload,'$._claimEpochs') AS epochs FROM runs_rows WHERE id=?").get(r.id);
  return value?.epochs ? epochList(JSON.parse(String(value.epochs))) : [];
}
function eventEpochs(c, kind) {
  const list = c[kind === "start" ? "startEpochs" : "endEpochs"], single = c[kind === "start" ? "startEpoch" : "endEpoch"];
  return list !== undefined ? epochList(list) : single !== undefined ? epochList([single]) : [];
}
function candidateStarts(c) {
  return [...Object.values(c.startEvidence ?? {}), ...c.start ? [{ event: c.start, epochs: eventEpochs(c, "start"), ambiguous: c.ambiguous }] : []].sort((a, b) => a.event.sequence - b.event.sequence);
}
function mergeEpochs(db, known, observed) {
  const merged = [...new Set([...known, ...observed])];
  if (merged.length > RUN_LIMITS.observationEpochs) {
    runCaptureUnavailable(db);
    return known;
  }
  return merged;
}
function runEventEpochs(db, r, kind) {
  const value = db.prepare(`SELECT json_extract(payload,'$._${kind}Epochs') AS epochs,json_extract(payload,'$._epoch') AS epoch FROM runs_rows WHERE id=?`).get(r.id);
  return value?.epochs ? epochList(JSON.parse(String(value.epochs))) : integer3(value?.epoch) ? [Number(value.epoch)] : [];
}
function claimFence(value) {
  requireProgress(Array.isArray(value) && value.length === 2 && identifier2(value[0]) && typeof value[1] === "string" && /^[a-f0-9]{64}$/.test(value[1]), "corrupt");
  return value;
}
function row(value) {
  requireProgress(typeof value === "string" && Buffer.byteLength(value) <= RUN_LIMITS.dtoBytes, "corrupt");
  let r;
  try {
    r = JSON.parse(value);
  } catch {
    requireProgress(false, "corrupt");
  }
  requireProgress(obj(r) && identifier2(r.id) && identifier2(r.source) && identifier2(r.parentSessionId) && (r.childSessionId === null || identifier2(r.childSessionId)) && obj(r.ran) && ["unknown", "running", "succeeded", "failed", "interrupted"].includes(r.ran.state), "corrupt");
  if (Object.hasOwn(r, "_retiredClaim")) {
    requireProgress(r.childSessionId !== null, "corrupt");
    claimFence(r._retiredClaim);
    delete r._retiredClaim;
  }
  if (Object.hasOwn(r, "_startEvent")) {
    requireProgress(r.childSessionId !== null && r.ran.startedAt !== null, "corrupt");
    startEvent(r._startEvent);
    delete r._startEvent;
  }
  if (Object.hasOwn(r, "_epoch")) {
    requireProgress(integer3(r._epoch), "corrupt");
    delete r._epoch;
  }
  for (const key of ["_startEpochs", "_endEpochs", "_claimEpochs"])
    if (Object.hasOwn(r, key)) {
      epochList(r[key]);
      delete r[key];
    }
  if (Object.hasOwn(r, "_refresh")) {
    requireProgress(Array.isArray(r._refresh) && r._refresh.length === 2 && integer3(r._refresh[0]) && [0, 1, false, true].includes(r._refresh[1]), "corrupt");
    delete r._refresh;
  }
  const keys = (v, allowed) => obj(v) && Object.keys(v).length === allowed.length && Object.keys(v).every((k) => allowed.includes(k));
  const time = (v) => v === null || integer3(v);
  requireProgress(keys(r, ["id", "kind", "source", "parentSessionId", "childSessionId", "tool", "agent", "description", "dispatch", "planContext", "ran", "claimed", "accepted"]) && ["dispatch", "historical-session"].includes(r.kind) && [null, "subagent", "task"].includes(r.tool) && (r.agent === null || typeof r.agent === "string" && r.agent.length <= 80) && (r.description === null || typeof r.description === "string" && r.description.length <= 200), "corrupt");
  requireProgress(r.dispatch === null || keys(r.dispatch, ["messageId", "callId", "at"]) && identifier2(r.dispatch.messageId) && identifier2(r.dispatch.callId) && integer3(r.dispatch.at), "corrupt");
  requireProgress(r.planContext === null || keys(r.planContext, ["plan", "revision", "observedAt"]) && identifier2(r.planContext.plan) && integer3(r.planContext.revision) && integer3(r.planContext.observedAt), "corrupt");
  requireProgress(keys(r.ran, ["state", "dispatchState", "startedAt", "endedAt", "updatedAt", "provenance", "eventId", "sequence", "errorType", "interruptionReason"]) && ["pending", "returned", "failed-unconfirmed", "unconfirmed", "historical"].includes(r.ran.dispatchState) && ["dispatch", "native-event", "native-session"].includes(r.ran.provenance) && time(r.ran.startedAt) && time(r.ran.endedAt) && integer3(r.ran.updatedAt) && (r.ran.eventId === null || identifier2(r.ran.eventId)) && time(r.ran.sequence) && (r.ran.errorType === null || r.ran.errorType === safeErrorType(r.ran.errorType)) && [null, "user", "shutdown", "superseded", "inactivity", "unknown"].includes(r.ran.interruptionReason), "corrupt");
  if (r.claimed)
    claimValue(r.claimed);
  if (r.accepted)
    requireProgress(keys(r.accepted, ["plan", "revision", "items", "omittedItems"]) && identifier2(r.accepted.plan) && integer3(r.accepted.revision) && integer3(r.accepted.omittedItems) && Array.isArray(r.accepted.items) && r.accepted.items.length <= 50 && r.accepted.items.every((i) => keys(i, ["id", "status"]) && identifier2(i.id) && ["pending", "working", "blocked", "done", "skipped"].includes(i.status)), "corrupt");
  return r;
}
function save(db, r, retiredClaim, provenStart, evidence) {
  const existing = db.prepare("SELECT json_extract(payload,'$._retiredClaim') AS fence,json_extract(payload,'$._startEvent') AS start,json_extract(payload,'$._epoch') AS epoch,json_extract(payload,'$._startEpochs') AS start_epochs,json_extract(payload,'$._endEpochs') AS end_epochs,json_extract(payload,'$.ran.eventId') AS event,json_extract(payload,'$._refresh') AS refresh FROM runs_rows WHERE id=?").get(r.id);
  const fence = retiredClaim ?? (existing?.fence ? claimFence(JSON.parse(String(existing.fence))) : undefined);
  const start = provenStart ?? (existing?.start ? startEvent(JSON.parse(String(existing.start))) : undefined);
  const startEpochs = evidence?.start ?? (existing?.start_epochs ? epochList(JSON.parse(String(existing.start_epochs))) : undefined);
  const endEpochs = r.ran.endedAt === null ? undefined : evidence?.end ?? (existing?.event === r.ran.eventId && existing?.end_epochs ? epochList(JSON.parse(String(existing.end_epochs))) : undefined);
  const refresh = existing?.refresh ? JSON.parse(String(existing.refresh)) : undefined;
  const claims = r.claimed ? evidence?.claim ?? claimEpochs(db, r) : undefined;
  const payload = { ...r, ...fence ? { _retiredClaim: fence } : {}, ...start ? { _startEvent: start } : {}, ...existing?.epoch !== null && existing?.epoch !== undefined ? { _epoch: existing.epoch } : {}, ...startEpochs ? { _startEpochs: startEpochs } : {}, ...endEpochs ? { _endEpochs: endEpochs } : {}, ...claims ? { _claimEpochs: claims } : {}, ...refresh ? { _refresh: [refresh[0], Number(refresh[1])] } : {} };
  let text = JSON.stringify(payload);
  if (Buffer.byteLength(text) > RUN_LIMITS.dtoBytes) {
    r.agent = null;
    r.description = null;
    r.accepted = null;
    payload.agent = null;
    payload.description = null;
    payload.accepted = null;
    loss(db);
    text = JSON.stringify(payload);
  }
  if (Buffer.byteLength(text) > RUN_LIMITS.dtoBytes) {
    const proof = claims?.find((epoch) => startEpochs?.includes(epoch));
    if (payload._startEpochs)
      payload._startEpochs = proof === undefined ? [] : [proof];
    if (payload._claimEpochs)
      payload._claimEpochs = proof === undefined ? [] : [proof];
    if (payload._endEpochs)
      payload._endEpochs = [];
    runCaptureUnavailable(db);
    text = JSON.stringify(payload);
  }
  if (Buffer.byteLength(text) > RUN_LIMITS.dtoBytes) {
    runCaptureUnavailable(db);
    return false;
  }
  row(text);
  db.prepare("UPDATE runs_rows SET child=?,terminal=?,payload=? WHERE id=?").run(r.childSessionId, Number(["succeeded", "failed", "interrupted"].includes(r.ran.state) || r.ran.dispatchState === "failed-unconfirmed" || r.ran.dispatchState === "unconfirmed" && r.childSessionId === null), text, r.id);
  bump(db);
  return true;
}
function retainedCount(db) {
  return Number(db.prepare("SELECT (SELECT count(*) FROM runs_rows)+(SELECT count(*) FROM runs_jobs)+(SELECT count(*) FROM runs_retired)+(SELECT count(*) FROM runs_recovery_lease)+(SELECT count(*) FROM runs_claims)+(SELECT count(*) FROM runs_recovery_work) AS n").get().n);
}
function capacity(db, parent) {
  for (let attempts = 0;attempts < 4; attempts++) {
    const fullParent = parent && Number(db.prepare("SELECT count(*) AS n FROM runs_rows WHERE source=? AND parent=?").get(parent.source, parent.parent).n) >= RUN_LIMITS.parent;
    if (!fullParent && retainedCount(db) < RUN_LIMITS.total)
      return true;
    const labelled = labelledIntentsInstalled(db) ? "AND NOT EXISTS(SELECT 1 FROM delegation_labels i WHERE i.dispatch=runs_rows.id)" : "";
    const victim = db.prepare(`SELECT id,source,child,payload FROM runs_rows WHERE terminal=1 AND NOT EXISTS(SELECT 1 FROM runs_intents i WHERE i.dispatch=runs_rows.id) ${labelled}
      AND (child IS NULL OR NOT EXISTS(SELECT 1 FROM runs_rows d WHERE d.source=runs_rows.source AND d.parent=runs_rows.child)
        OR EXISTS(SELECT 1 FROM runs_rows edge WHERE edge.source=runs_rows.source AND edge.parent=runs_rows.parent AND edge.child=runs_rows.child AND edge.id!=runs_rows.id))
      ${fullParent ? "AND source=? AND parent=?" : ""} ORDER BY at,id LIMIT 1`).get(...fullParent ? [parent.source, parent.parent] : []);
    if (!victim) {
      loss(db);
      return false;
    }
    const r = row(victim.payload);
    const dropped = JSON.parse(String(victim.payload))._retiredClaim;
    if ((r.claimed || dropped) && r.childSessionId) {
      const fences = new Map(dropped ? [dropped] : []);
      if (r.claimed)
        fences.set(r.claimed.oid, hash3([r.claimed.outcome, r.claimed.summary]));
      if (retainedCount(db) + fences.size - 1 > RUN_LIMITS.total) {
        loss(db);
        return false;
      }
      for (const [oid, digest] of fences)
        db.prepare("INSERT INTO runs_retired VALUES(?,?,?,?,?) ON CONFLICT(source,child,oid) DO UPDATE SET execution=max(execution,excluded.execution)").run(r.source, r.childSessionId, r.ran.sequence ?? 0, oid, digest);
    }
    db.prepare("DELETE FROM runs_rows WHERE id=?").run(victim.id);
    loss(db);
  }
  return false;
}
function metadataString(v, max) {
  return typeof v === "string" ? v.replace(/[\u0000\r\n\t\u2028\u2029]/g, " ").slice(0, max) || null : null;
}
function safeErrorType(v) {
  return typeof v === "string" && /^[A-Za-z0-9_.:-]{1,80}$/.test(v) ? v : "unknown";
}
function hash3(v) {
  return createHash4("sha256").update(canonical(v)).digest("hex");
}
function keyId(k) {
  return hash3([k.source, k.parent, k.message, k.call]);
}
function candidate(db, source, child) {
  const r = db.prepare("SELECT CASE WHEN length(CAST(payload AS BLOB))<=4096 THEN payload END AS payload FROM runs_candidates WHERE source=? AND child=?").get(source, child);
  if (!r)
    return null;
  requireProgress(typeof r.payload === "string", "corrupt");
  return JSON.parse(r.payload);
}
function provenStart(db, r) {
  const stored = db.prepare("SELECT json_extract(payload,'$._startEvent') AS start FROM runs_rows WHERE id=?").get(r.id);
  const proof = stored?.start ? startEvent(JSON.parse(String(stored.start))) : r.ran.state === "running" && r.ran.eventId && r.ran.sequence !== null ? [r.ran.eventId, r.ran.sequence] : null;
  return proof && r.childSessionId && r.ran.startedAt !== null ? { source: r.source, child: r.childSessionId, id: proof[0], sequence: proof[1], at: r.ran.startedAt, state: "running", errorType: null, interruptionReason: null } : null;
}
function nextStart(db, start) {
  const stored = db.prepare(`SELECT payload,coalesce(json_extract(payload,'$._startEvent[1]'),CASE WHEN json_extract(payload,'$.ran.state')='running' THEN json_extract(payload,'$.ran.sequence') END) AS sequence
    FROM runs_rows WHERE source=? AND child=? AND message IS NOT NULL AND sequence>? ORDER BY sequence LIMIT 1`).get(start.source, start.child, start.sequence);
  const known = stored ? provenStart(db, row(stored.payload)) : null, c = candidate(db, start.source, start.child), pending = c && candidateStarts(c).find((s) => s.event.sequence > start.sequence)?.event;
  return pending && pending.sequence > start.sequence && (!known || pending.sequence < known.sequence) ? pending : known;
}
// shared/run-intents.ts
import { randomUUID as randomUUID2 } from "node:crypto";

// shared/delegation-view.ts
var DELEGATION_VIEW_LIMITS = Object.freeze({
  receipts: 128,
  plans: 2048,
  planReceipts: 4096,
  tasks: 50,
  identifierCodeUnits: 200,
  reasonCodeUnits: BLOCKER_LIMITS.textCodeUnits,
  inputBytes: SEARCH_LIMITS.inputBytes,
  responseBytes: SEARCH_LIMITS.responseBytes,
  tokenBytes: SEARCH_LIMITS.cursorBytes
});

// shared/run-intents.ts
function readIntent(r) {
  if (!r)
    return null;
  requireProgress(typeof r.payload === "string", "corrupt");
  return { ...JSON.parse(r.payload), dispatch: r.dispatch };
}
function activeIntent(db, source, parent, label) {
  if (label !== undefined && !labelledIntentsInstalled(db))
    return null;
  return readIntent(label === undefined ? db.prepare("SELECT dispatch,CASE WHEN length(CAST(payload AS BLOB))<=16384 THEN payload END AS payload FROM runs_intents WHERE source=? AND parent=?").get(source, parent) : db.prepare("SELECT dispatch,payload FROM delegation_labels WHERE source=? AND parent=? AND label=?").get(source, parent, label));
}
function labelledIntentCount(db, source, parent, plan) {
  if (!labelledIntentsInstalled(db))
    return 0;
  return Number((plan === undefined ? db.prepare("SELECT count(*) AS n FROM delegation_labels WHERE source=? AND parent=?").get(source, parent) : db.prepare("SELECT count(*) AS n FROM delegation_labels WHERE source=? AND parent=? AND plan=?").get(source, parent, plan)).n);
}
function labelledFenceReason(d, generation, cleanupRev) {
  if (!integer3(d.generation) || !integer3(d.cleanupRev))
    return "invalid";
  return d.cleanupRev !== cleanupRev ? "closed" : d.generation !== generation ? "capture-disabled" : null;
}
function intentDisposition(db, i, state, reason, dispatch, receipt) {
  const run = dispatch ? db.prepare("SELECT message,call,child FROM runs_rows WHERE id=? AND source=? AND parent=?").get(dispatch, i.caller.sourceId, i.caller.sessionId) : undefined;
  const declaration = { oid: i.request.oid, coordinatorSessionId: i.caller.sessionId, declaredRevision: i.request.rev, taskIds: [...i.request.assign], dispatch: run ? { tool: "subagent", messageId: String(run.message), callId: String(run.call) } : null };
  const fields = { state, memoryOnly: false, lostOnRestart: false, sourceId: i.caller.sourceId, declaration, ...dispatch ? { dispatchId: dispatch } : {}, ...reason ? { reason } : {}, ...state === "retired" && reason !== "cancelled" ? { recovery: "redeclare-or-link" } : {}, ...receipt ? { receipt, childSessionId: run?.child } : {} };
  const reply = { plan: i.request.plan, rev: i.request.rev, ...i.request.label === undefined ? { delegation: { ...fields, requires: "supported-next-delegation" } } : { labelledDelegation: { ...fields, requires: "matching-labelled-dispatch", label: i.request.label, generation: i.generation, cleanupRev: i.cleanupRev } } };
  db.prepare("UPDATE receipts SET receipt=? WHERE source=? AND plan=? AND oid=?").run(JSON.stringify(reply), i.caller.sourceId, i.request.plan, i.request.oid);
  return reply;
}

class PendingDelegationError extends ProgressError {
  constructor() {
    super("conflict");
  }
}
function retireCleanupIntent(db, source, plan) {
  if (runStorageCompatibility(db) !== "absent")
    db.prepare("DELETE FROM runs_intents WHERE source=? AND plan=?").run(source, plan);
  if (labelledIntentsInstalled(db)) {
    installLabelledCleanupGuards(db);
    db.prepare("DELETE FROM delegation_labels WHERE source=? AND plan=?").run(source, plan);
  }
}
function reservationObservation(db, i) {
  return db.prepare(`SELECT child,message,call,json_extract(payload,'$.ran.dispatchState') AS state FROM runs_rows WHERE id=? AND generation=? AND source=? AND parent=?`).get(i.dispatch, i.generation, i.caller.sourceId, i.caller.sessionId);
}
function declareIntent(db, r, actor, validate) {
  const c = runControl(db);
  requireProgress(c.enabled, "disabled");
  const payloadHash = hash3([r, actor.sourceId, actor.sessionId]);
  const cleanup = cleanupInstalled(db) ? cleanupState(db, actor.sourceId, r.plan) : undefined;
  requireProgress(cleanup?.state !== "deleted", "not-found");
  requireProgress(cleanup?.state !== "archived", "closed");
  const old = db.prepare("SELECT payload_hash,receipt FROM receipts WHERE source=? AND plan=? AND oid=?").get(actor.sourceId, r.plan, r.oid);
  if (old) {
    requireProgress(old.payload_hash === payloadHash, "operation-reused");
    const receipt = JSON.parse(String(old.receipt));
    const labelled = receipt.labelledDelegation;
    if (r.label !== undefined && ["pending", "reserved"].includes(labelled?.state)) {
      const reason = labelledFenceReason(labelled, c.generation, Number(cleanup?.generation ?? 0));
      const intent = activeIntent(db, actor.sourceId, actor.sessionId, r.label);
      if (reason || intent?.request.plan !== r.plan || intent.request.oid !== r.oid)
        return { ...receipt, labelledDelegation: { ...labelled, state: "retired", reason: reason ?? "missing-proof", recovery: "redeclare-or-link" } };
    }
    if (cleanup?.state === "visible" && ["pending", "reserved"].includes(receipt.delegation?.state)) {
      const intent = activeIntent(db, actor.sourceId, actor.sessionId);
      if (intent?.request.plan !== r.plan || intent.request.oid !== r.oid)
        return { ...receipt, delegation: { ...receipt.delegation, state: "retired", reason: "closed", recovery: "redeclare-or-link" } };
    }
    return receipt;
  }
  validate();
  if (r.label !== undefined)
    installLabelledIntents(db);
  const labelled = labelledIntentsInstalled(db);
  if (labelled && cleanupInstalled(db))
    db.exec(`DELETE FROM delegation_labels WHERE EXISTS(SELECT 1 FROM cleanup_state c WHERE c.source=delegation_labels.source AND c.plan=delegation_labels.plan AND c.generation!=delegation_labels.cleanup_rev)`);
  const current = activeIntent(db, actor.sourceId, actor.sessionId, r.label);
  if (r.label === undefined ? labelledIntentCount(db, actor.sourceId, actor.sessionId) > 0 : activeIntent(db, actor.sourceId, actor.sessionId))
    throw new PendingDelegationError;
  if (r.assign.length) {
    if (current)
      throw new PendingDelegationError;
    if (r.label !== undefined && db.prepare(`SELECT 1 FROM delegation_labels i,json_each(i.payload,'$.request.assign') item
      WHERE i.source=? AND i.plan=? AND item.value IN (SELECT value FROM json_each(?)) LIMIT 1`).get(actor.sourceId, r.plan, JSON.stringify(r.assign)))
      throw new PendingDelegationError;
    const count = db.prepare(`SELECT (SELECT count(*) FROM runs_intents)${labelled ? "+(SELECT count(*) FROM delegation_labels)" : ""} AS n`).get().n;
    requireProgress(Number(count) < RUN_LIMITS.intents, "busy");
  } else if (current) {
    if (r.label !== undefined && current.request.plan !== r.plan)
      throw new PendingDelegationError;
    intentDisposition(db, current, "retired", "cancelled", current.dispatch ?? undefined);
    deleteIntent(db, current);
  }
  const i = { request: r, caller: { sourceId: actor.sourceId, sessionId: actor.sessionId }, generation: c.generation, bindOid: `binding-${randomUUID2()}`, dispatch: null, ...r.label === undefined ? {} : { cleanupRev: Number(cleanup?.generation ?? 0) } };
  db.prepare("INSERT INTO receipts VALUES(?,?,?,?,?)").run(actor.sourceId, r.plan, r.oid, payloadHash, "{}");
  if (r.assign.length) {
    if (r.label === undefined)
      db.prepare("INSERT INTO runs_intents VALUES(?,?,?,?,?,NULL,?)").run(actor.sourceId, actor.sessionId, r.plan, r.oid, c.generation, JSON.stringify(i));
    else
      db.prepare("INSERT INTO delegation_labels VALUES(?,?,?,?,?,?,NULL,?,?)").run(actor.sourceId, actor.sessionId, r.label, r.plan, r.oid, c.generation, i.cleanupRev, JSON.stringify(i));
  }
  return intentDisposition(db, i, r.assign.length ? "pending" : "retired", r.assign.length ? undefined : "cancelled");
}
function reservedById(db, source, parent, dispatch) {
  const i = activeIntent(db, source, parent);
  if (i?.dispatch === dispatch)
    return i;
  if (!labelledIntentsInstalled(db))
    return null;
  const found = readIntent(db.prepare("SELECT dispatch,payload FROM delegation_labels WHERE source=? AND parent=? AND dispatch=?").get(source, parent, dispatch));
  if (!found)
    return null;
  const cleanup = cleanupInstalled(db) ? cleanupState(db, source, found.request.plan) : undefined;
  return found.cleanupRev === Number(cleanup?.generation ?? 0) ? found : null;
}
function reservedIntent(db, k) {
  return reservedById(db, k.source, k.parent, keyId(k));
}
function deleteIntent(db, i) {
  if (i.request.label === undefined)
    db.prepare("DELETE FROM runs_intents WHERE source=? AND parent=? AND oid=?").run(i.caller.sourceId, i.caller.sessionId, i.request.oid);
  else
    db.prepare("DELETE FROM delegation_labels WHERE source=? AND parent=? AND label=? AND oid=?").run(i.caller.sourceId, i.caller.sessionId, i.request.label, i.request.oid);
}
function settleIntent(db, i, receipt, reason) {
  intentDisposition(db, i, receipt ? "bound" : "retired", reason, i.dispatch ?? undefined, receipt);
  deleteIntent(db, i);
}
function delegationAssignmentRecovery(db, sourceId, plan, sessionId, a, budget) {
  const current = db.prepare("SELECT length(CAST(snapshot AS BLOB)) AS bytes,CASE WHEN length(CAST(snapshot AS BLOB))<=? THEN snapshot END AS snapshot FROM plans WHERE source=? AND id=?").get(Math.max(0, budget), sourceId, plan);
  const result = { bytes: Number(current?.bytes ?? 0), complete: true, recovered: false, finished: false };
  if (!current)
    return result;
  if (typeof current.snapshot !== "string") {
    result.complete = false;
    return result;
  }
  try {
    const p = JSON.parse(current.snapshot);
    if (p.sourceId !== sourceId || p.id !== plan || p.sessionId !== sessionId || !Number.isSafeInteger(p.revision) || !Array.isArray(p.items) || !Array.isArray(p.links))
      result.complete = false;
    else {
      result.finished = p.lifecycle === "active" ? false : ["finished", "failed", "cancelled"].includes(p.lifecycle) ? true : null;
      result.recovered = p.revision > a.declaredRevision && a.taskIds.length > 0 && a.taskIds.every((id) => {
        const item = p.items.find((i) => i?.id === id);
        return item?.kind === "task" && identifier2(item.assigneeSessionId) && item.assigneeSessionId !== sessionId && p.links.some((l) => l?.sessionId === item.assigneeSessionId && Array.isArray(l.itemIds) && l.itemIds.includes(id));
      });
    }
  } catch {
    result.complete = false;
  }
  return result;
}
function coordinatedPlans(db, sourceId, sessionId) {
  const rows = db.prepare("SELECT rowid AS row,octet_length(snapshot) AS bytes FROM plans WHERE source=? ORDER BY rowid DESC LIMIT ?").all(sourceId, DELEGATION_VIEW_LIMITS.plans + 1);
  let bytes = 0, admitted = 0;
  while (admitted < rows.length && admitted < DELEGATION_VIEW_LIMITS.plans && bytes + Number(rows[admitted].bytes) <= DELEGATION_VIEW_LIMITS.inputBytes)
    bytes += Number(rows[admitted++].bytes);
  const owned = !admitted ? [] : db.prepare(`SELECT id,owner FROM (SELECT id,CASE WHEN json_valid(snapshot) THEN json_extract(snapshot,'$.sessionId') END AS owner FROM plans WHERE source=? AND rowid>=?)
    WHERE owner=? OR owner IS NULL`).all(sourceId, rows[admitted - 1].row, sessionId);
  const ids = new Set(owned.filter((r) => r.owner !== null).map((r) => String(r.id))), covered = admitted === rows.length;
  if (!covered)
    for (const r of db.prepare(`SELECT DISTINCT plan FROM (SELECT source,plan,receipt FROM receipts ORDER BY rowid DESC LIMIT ?)
    WHERE source=? AND json_valid(receipt) AND ? IN (json_extract(receipt,'$.delegation.declaration.coordinatorSessionId'),json_extract(receipt,'$.labelledDelegation.declaration.coordinatorSessionId'))`).all(DELEGATION_VIEW_LIMITS.planReceipts, sourceId, sessionId))
      ids.add(String(r.plan));
  return { ids: [...ids], complete: covered && owned.every((r) => r.owner !== null) };
}
function delegationRefusals(db, binding, sourceId, sessionId) {
  requireProgress(identifier2(sourceId) && identifier2(sessionId));
  const result = { sourceId, sessionId, complete: true, refusals: [] };
  if (!binding.verified || binding.sourceId !== sourceId || db.prepare("SELECT verified FROM sources WHERE id=?").get(sourceId)?.verified !== 1) {
    result.complete = false;
    return result;
  }
  const control = runControl(db);
  if (!control.enabled) {
    result.complete = false;
    return result;
  }
  const plans = coordinatedPlans(db, sourceId, sessionId);
  result.complete = plans.complete;
  if (!plans.ids.length)
    return result;
  const own = JSON.stringify(plans.ids), scope = "FROM receipts WHERE source=? AND plan IN (SELECT value FROM json_each(?))";
  const beyond = db.prepare(`SELECT rowid AS row ${scope} ORDER BY rowid DESC LIMIT 1 OFFSET ?`).get(sourceId, own, DELEGATION_VIEW_LIMITS.planReceipts);
  const rows = db.prepare(`SELECT plan,oid,length(CAST(receipt AS BLOB)) AS bytes,CASE WHEN length(CAST(receipt AS BLOB))<=16384 THEN receipt END AS receipt ${scope} AND rowid>?
    AND CASE WHEN json_valid(receipt) THEN json_type(receipt,'$.delegation') IS NOT NULL OR json_type(receipt,'$.labelledDelegation') IS NOT NULL ELSE 1 END
    ORDER BY rowid DESC LIMIT ?`).all(sourceId, own, beyond?.row ?? -1, DELEGATION_VIEW_LIMITS.receipts + 1);
  if (beyond || rows.length > DELEGATION_VIEW_LIMITS.receipts)
    result.complete = false;
  let bytes = 0;
  const seen = new Set, unreadablePlans = new Set;
  for (const row of rows.slice(0, DELEGATION_VIEW_LIMITS.receipts)) {
    bytes += Number(row.bytes);
    if (bytes > DELEGATION_VIEW_LIMITS.inputBytes) {
      result.complete = false;
      break;
    }
    if (typeof row.receipt !== "string") {
      result.complete = false;
      unreadablePlans.add(String(row.plan));
      continue;
    }
    let r;
    try {
      r = JSON.parse(row.receipt);
    } catch {
      result.complete = false;
      unreadablePlans.add(String(row.plan));
      continue;
    }
    const d = r?.labelledDelegation ?? r?.delegation;
    if (!d)
      continue;
    const label = r?.labelledDelegation ? d.label : undefined;
    if (r?.labelledDelegation && !identifier2(label)) {
      result.complete = false;
      unreadablePlans.add(String(row.plan));
      continue;
    }
    const key = label === undefined ? String(row.plan) : JSON.stringify([row.plan, label]);
    if (seen.has(key) || unreadablePlans.has(String(row.plan)))
      continue;
    const a = d.declaration;
    if (!a) {
      result.complete = false;
      seen.add(key);
      continue;
    }
    if (d.sourceId !== sourceId || a.coordinatorSessionId !== sessionId)
      continue;
    seen.add(key);
    if (!identifier2(row.plan) || r.plan !== row.plan || a.oid !== row.oid || !identifier2(a.oid) || !Number.isSafeInteger(a.declaredRevision) || a.declaredRevision < 1 || r.rev !== a.declaredRevision || !Array.isArray(a.taskIds) || a.taskIds.length > DELEGATION_VIEW_LIMITS.tasks || !a.taskIds.every(identifier2) || new Set(a.taskIds).size !== a.taskIds.length || a.dispatch !== null && (!a.dispatch || a.dispatch.tool !== "subagent" || !identifier2(a.dispatch.messageId) || !identifier2(a.dispatch.callId))) {
      result.complete = false;
      continue;
    }
    const cleanup = cleanupInstalled(db) ? cleanupState(db, sourceId, r.plan) : undefined;
    if (cleanup?.state === "archived" || cleanup?.state === "deleted")
      continue;
    if (["pending", "reserved"].includes(d.state) && (d.state === "reserved" !== (a.dispatch !== null) || !a.taskIds.length)) {
      result.complete = false;
      continue;
    }
    const pending = ["pending", "reserved"].includes(d.state);
    const current = pending ? activeIntent(db, sourceId, sessionId, label) : null;
    const orphaned = pending && (!current || current.request.plan !== r.plan || current.request.oid !== row.oid);
    const fence = pending && label !== undefined ? labelledFenceReason(d, control.generation, Number(cleanup?.generation ?? 0)) : null;
    if (fence === "invalid" || orphaned && !fence && label === undefined && cleanup?.state !== "visible") {
      result.complete = false;
      continue;
    }
    const reason = fence ?? (orphaned ? label === undefined ? "closed" : "missing-proof" : d.reason);
    if (!orphaned && !fence && d.state !== "retired" || reason === "cancelled" || !a.taskIds.length)
      continue;
    const recovery = delegationAssignmentRecovery(db, sourceId, r.plan, sessionId, a, DELEGATION_VIEW_LIMITS.inputBytes - bytes);
    bytes += recovery.bytes;
    if (!recovery.complete || recovery.finished === null)
      result.complete = false;
    if (recovery.recovered || recovery.finished && reason !== "closed")
      continue;
    if (result.refusals.length === 3) {
      result.complete = false;
      continue;
    }
    const reasons = ["relevant-change", "conflict", "structural-change", "closed", "assignment", "source-unverified", "unverified", "incomplete-proof", "missing-proof", "budget", "dispatch-unconfirmed", "binding", "disabled", "capture-disabled", "not-found", "storage", "corrupt", "schema", "busy"];
    result.refusals.push({ plan: r.plan, ...label === undefined ? {} : { label }, declaration: { oid: a.oid, coordinatorSessionId: sessionId, declaredRevision: a.declaredRevision, taskIds: [...a.taskIds], dispatch: a.dispatch ? { tool: "subagent", messageId: a.dispatch.messageId, callId: a.dispatch.callId } : null }, reason: reasons.includes(reason) ? reason : "unverified", recovery: "redeclare-or-link" });
  }
  return result;
}
// shared/run-claims.ts
function claimHash(r) {
  return hash3([r.outcome, r.summary]);
}
function claimFits(db, r, claim, epochs = claimEpochs(db, r), start = provenStart(db, r)) {
  if (!start || claim.reportedAt < start.at || r.ran.endedAt !== null && claim.reportedAt > r.ran.endedAt)
    return false;
  if (r.ran.state === "unknown" || !factContinuity(runEventEpochs(db, r, "start"), epochs)) {
    loss(db);
    return false;
  }
  const next = nextStart(db, start);
  return !next || next.at >= start.at && claim.reportedAt < next.at;
}
function claimOwners(db, source, child, claim, epochs) {
  return db.prepare(`SELECT payload FROM runs_rows WHERE source=? AND child=? AND message IS NOT NULL
    AND json_extract(payload,'$.ran.startedAt')<=? AND (json_extract(payload,'$.ran.endedAt') IS NULL OR json_extract(payload,'$.ran.endedAt')>=?)
    ORDER BY coalesce(json_extract(payload,'$._startEvent[1]'),CASE WHEN json_extract(payload,'$.ran.state')='running' THEN json_extract(payload,'$.ran.sequence') END) DESC LIMIT 2`).all(source, child, claim.reportedAt, claim.reportedAt).map((v) => row(v.payload)).filter((r) => claimFits(db, r, claim, epochs));
}
function attachClaim(db, r) {
  if (!r.childSessionId || r.ran.startedAt === null || r.claimed)
    return;
  const claims = db.prepare("SELECT * FROM runs_claims WHERE source=? AND child=? LIMIT 2").all(r.source, r.childSessionId);
  const matching = claims.filter((c) => {
    const { claim, epochs } = stagedClaim(String(c.payload));
    return claimFits(db, r, claim, epochs) && (Number(c.execution) === 0 || Number(c.execution) <= Number(r.ran.sequence));
  });
  if (matching.length !== 1)
    return;
  const { claim, epochs } = stagedClaim(String(matching[0].payload)), owners = claimOwners(db, r.source, r.childSessionId, claim, epochs);
  if (owners.length !== 1 || owners[0].id !== r.id)
    return;
  r.claimed = { ...claim, association: "execution" };
  if (!save(db, r, undefined, undefined, { claim: epochs })) {
    r.claimed = null;
    return;
  }
  db.prepare("DELETE FROM runs_claims WHERE source=? AND child=? AND execution=?").run(r.source, r.childSessionId, matching[0].execution);
}
function reassociateClaims(db, source, child) {
  for (const staged of db.prepare("SELECT payload FROM runs_claims WHERE source=? AND child=? LIMIT ?").all(source, child, RUN_LIMITS.claims)) {
    const { claim, epochs } = stagedClaim(String(staged.payload));
    const owners = claimOwners(db, source, child, claim, epochs);
    if (owners.length === 1)
      attachClaim(db, owners[0]);
  }
}
function knownHandoff(db, source, child, oid) {
  return !!(db.prepare("SELECT 1 FROM runs_claims WHERE source=? AND child=? AND oid=?").get(source, child, oid) ?? db.prepare("SELECT 1 FROM runs_retired WHERE source=? AND child=? AND oid=?").get(source, child, oid) ?? db.prepare("SELECT 1 FROM runs_rows WHERE source=? AND child=? AND (json_extract(payload,'$.claimed.oid')=? OR json_extract(payload,'$._retiredClaim[0]')=?) LIMIT 1").get(source, child, oid, oid));
}
function handoff(db, r, actor, now, epoch = observationEpoch(db)) {
  requireProgress(runControl(db).enabled, "disabled");
  requireProgress(actor.verifiedSource && identifier2(actor.parentId) && actor.ancestry?.[0] === actor.parentId && actor.ancestry.length <= 32, "assignment");
  requireProgress(db.prepare("SELECT verified FROM sources WHERE id=?").get(actor.sourceId)?.verified === 1, "source-unverified");
  const existing = db.prepare("SELECT payload FROM runs_rows WHERE source=? AND child=? AND json_extract(payload,'$.claimed.oid')=? LIMIT 1").get(actor.sourceId, actor.sessionId, r.oid);
  if (existing) {
    const owner = row(existing.payload), claim = owner.claimed;
    requireProgress(hash3([claim.outcome, claim.summary]) === claimHash(r), "operation-reused");
    if (claimFits(db, owner, claim))
      return { handoff: claim };
    loss(db);
    if (!saveFacts(db, owner, provenStart(db, owner)))
      return { error: "busy" };
  }
  const oldClaim = db.prepare("SELECT hash FROM runs_retired WHERE source=? AND child=? AND oid=?").get(actor.sourceId, actor.sessionId, r.oid) ?? db.prepare("SELECT json_extract(payload,'$._retiredClaim[1]') AS hash FROM runs_rows WHERE source=? AND child=? AND json_extract(payload,'$._retiredClaim[0]')=? LIMIT 1").get(actor.sourceId, actor.sessionId, r.oid);
  if (oldClaim)
    return { error: oldClaim.hash === claimHash(r) ? "not-found" : "operation-reused" };
  const retired = db.prepare("SELECT max(execution) AS execution FROM runs_retired WHERE source=? AND child=?").get(actor.sourceId, actor.sessionId);
  const c = candidate(db, actor.sourceId, actor.sessionId);
  const retained = db.prepare("SELECT json_extract(payload,'$.ran.sequence') AS seq,json_extract(payload,'$.ran.startedAt') AS started_at FROM runs_rows WHERE source=? AND child=? AND json_extract(payload,'$.ran.state')='running' ORDER BY at DESC LIMIT 1").get(actor.sourceId, actor.sessionId);
  const execution = c?.start?.sequence ?? Number(retained?.seq ?? 0);
  const staged = db.prepare("SELECT oid,hash,payload FROM runs_claims WHERE source=? AND child=? AND (execution=? OR oid=?) LIMIT 1").get(actor.sourceId, actor.sessionId, execution, r.oid);
  if (staged) {
    if (staged.oid !== r.oid)
      return { error: "conflict" };
    if (staged.hash !== claimHash(r))
      return { error: "operation-reused" };
    return { handoff: stagedClaim(String(staged.payload)).claim };
  }
  const runs = db.prepare("SELECT payload FROM runs_rows WHERE source=? AND child=? ORDER BY at DESC LIMIT 2").all(actor.sourceId, actor.sessionId).map((v) => row(v.payload));
  if (!integer3(epoch))
    return { error: "invalid" };
  const epochs = observationInterrupted(db, epoch) ? [] : [epoch];
  const current = claimOwners(db, actor.sourceId, actor.sessionId, { oid: r.oid, outcome: r.outcome, summary: r.summary, reportedAt: now, sessionId: actor.sessionId, association: "session-only" }, epochs);
  const currentStart = c?.start?.at ?? retained?.started_at ?? runs.find((v) => v.ran.startedAt !== null)?.ran.startedAt;
  if (current.some((v) => v.claimed) || runs.some((v) => v.claimed && currentStart === v.ran.startedAt))
    return { error: "conflict" };
  if (retired?.execution !== null && retired?.execution !== undefined && execution <= Number(retired.execution))
    return { error: "not-found" };
  if (Number(db.prepare("SELECT count(*) AS n FROM runs_claims").get().n) >= RUN_LIMITS.claims || !capacity(db))
    return { error: "busy" };
  const claim = { oid: r.oid, outcome: r.outcome, summary: r.summary, reportedAt: now, sessionId: actor.sessionId, association: "session-only" };
  db.prepare("INSERT INTO runs_claims VALUES(?,?,?,?,?,?)").run(actor.sourceId, actor.sessionId, execution, r.oid, claimHash(r), JSON.stringify({ ...claim, _epochs: epochs }));
  if (current.length === 1) {
    attachClaim(db, current[0]);
    if (current[0].claimed)
      return { handoff: current[0].claimed };
  }
  if (runs.some((v) => v.ran.startedAt !== null))
    loss(db);
  bump(db);
  return { handoff: claim };
}
function saveFacts(db, r, start, evidence) {
  let retiredClaim;
  let restaged = false;
  const detachedClaim = r.claimed;
  if (r.claimed && !claimFits(db, r, r.claimed, claimEpochs(db, r), start)) {
    const claim = { ...r.claimed, association: "session-only" };
    const room = Number(db.prepare("SELECT count(*) AS n FROM runs_claims").get().n) < RUN_LIMITS.claims && retainedCount(db) < RUN_LIMITS.total;
    restaged = room && Boolean(db.prepare("INSERT INTO runs_claims VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING").run(r.source, r.childSessionId, 0, claim.oid, hash3([claim.outcome, claim.summary]), JSON.stringify({ ...claim, _epochs: claimEpochs(db, r) })).changes);
    if (!restaged) {
      retiredClaim = [claim.oid, hash3([claim.outcome, claim.summary])];
      loss(db);
    }
    r.claimed = null;
  }
  if (!save(db, r, retiredClaim, start ? [start.id, start.sequence] : undefined, evidence)) {
    if (restaged)
      db.prepare("DELETE FROM runs_claims WHERE source=? AND child=? AND execution=0 AND oid=?").run(r.source, r.childSessionId, detachedClaim.oid);
    return false;
  }
  attachClaim(db, r);
  if (restaged && r.childSessionId)
    reassociateClaims(db, r.source, r.childSessionId);
  return true;
}
// shared/run-recovery.ts
import { randomUUID as randomUUID3 } from "node:crypto";

// shared/run-read.ts
function identity2(db, binding, r) {
  requireProgress(identifier2(r.storeId) && identifier2(r.source) && identifier2(r.root));
  requireProgress(obj(r.binding) && Object.keys(r.binding).length === 2 && r.binding.sourceId === binding.sourceId && r.binding.verified === binding.verified && binding.sourceId === r.source && binding.verified, "conflict");
  const m = db.prepare("SELECT store_id,enabled FROM meta WHERE singleton=1").get();
  requireProgress(m.store_id === r.storeId, "conflict");
  requireProgress(db.prepare("SELECT verified FROM sources WHERE id=?").get(r.source)?.verified === 1, "binding");
  requireProgress(db.prepare("SELECT 1 FROM sessions WHERE source=? AND id=?").get(r.source, r.root), "not-found");
  return m;
}
function scopedParents(db, source, root) {
  const ids = new Set([root]);
  let frontier = [root], complete = true;
  for (let depth = 0;frontier.length && depth < RUN_LIMITS.depth; depth++) {
    const next = [];
    for (const parent of frontier) {
      const children = db.prepare("SELECT DISTINCT child FROM runs_rows WHERE source=? AND parent=? AND child IS NOT NULL LIMIT ?").all(source, parent, RUN_LIMITS.traversal + 1);
      for (const r of children) {
        const id = String(r.child);
        if (ids.has(id))
          continue;
        if (ids.size >= RUN_LIMITS.traversal) {
          complete = false;
          break;
        }
        ids.add(id);
        next.push(id);
      }
    }
    frontier = next;
    if (depth === RUN_LIMITS.depth - 1 && next.length)
      complete = false;
  }
  return { ids: [...ids], complete };
}
function budgetReadRow(run) {
  const fits = () => Buffer.byteLength(JSON.stringify(run)) <= RUN_LIMITS.dtoBytes;
  if (!fits()) {
    run.agent = null;
    run.description = null;
  }
  while (run.accepted?.items.length && !fits()) {
    run.accepted.items.pop();
    run.accepted.omittedItems++;
  }
  if (!fits())
    run.accepted = null;
  const { latestForChild, superseded, ...stored } = run;
  row(JSON.stringify(stored));
  requireProgress(typeof latestForChild === "boolean" && typeof superseded === "boolean" && fits(), "corrupt");
}
var STATE = "json_extract(payload,'$.ran.state')";
var SUPERSEDED = `(r.message IS NOT NULL AND json_extract(r.payload,'$.ran.state')='running' AND (
  EXISTS(SELECT 1 FROM runs_rows d WHERE d.source=r.source AND d.child=r.child AND d.message IS NOT NULL AND d.id!=r.id
    AND coalesce(json_extract(d.payload,'$._startEvent[1]'),CASE WHEN json_extract(d.payload,'$.ran.state')='running' THEN json_extract(d.payload,'$.ran.sequence') END)
      >coalesce(json_extract(r.payload,'$._startEvent[1]'),json_extract(r.payload,'$.ran.sequence')))
  OR EXISTS(SELECT 1 FROM runs_rows h WHERE h.source=r.source AND h.child=r.child AND h.message IS NULL AND h.terminal=1
    AND json_extract(h.payload,'$.ran.endedAt')>json_extract(r.payload,'$.ran.startedAt')
    AND NOT EXISTS(SELECT 1 FROM runs_candidates c WHERE c.source=h.source AND c.child=h.child
      AND json_extract(c.payload,'$.start.at')>json_extract(h.payload,'$.ran.endedAt')
      AND coalesce(json_extract(c.payload,'$.end.sequence'),-1)<json_extract(c.payload,'$.start.sequence')))))`;
function captureState(enabled, f, now) {
  const capture = { enabled, state: f ? "last-known" : "unavailable", loss: f?.loss === 1 };
  if (f?.version === 2) {
    const sequence = Number(f.loss_sequence), lastLossAt = f.last_loss_at, dismissedThrough = Number(f.dismissed_loss_sequence);
    capture.lossNotice = { sequence, lastLossAt, dismissedThrough, attention: capture.loss && lastLossAt !== null && Math.max(0, now - lastLossAt) < 86400000 && sequence > dismissedThrough };
  }
  return capture;
}
function readRuns(db, binding, r, now = Date.now()) {
  const m = identity2(db, binding, r);
  requireProgress(r.view === undefined || r.view === "useful" || r.view === "history");
  requireProgress(r.plan === undefined === (r.cleanupRev === undefined));
  if (r.plan !== undefined) {
    requireProgress(identifier2(r.plan) && integer3(r.cleanupRev));
    const plan = db.prepare(`SELECT json_extract(snapshot,'$.sessionId') AS owner,
      EXISTS(SELECT 1 FROM json_each(snapshot,'$.links') l WHERE json_extract(l.value,'$.sessionId')=?) AS linked FROM plans WHERE source=? AND id=?`).get(r.root, r.source, r.plan);
    requireProgress(plan, "not-found");
    const incoming = runsInstalled(db) && db.prepare("SELECT 1 FROM runs_rows WHERE source=? AND child=? AND json_extract(payload,'$.planContext.plan')=? LIMIT 1").get(r.source, r.root, r.plan);
    const contributed = db.prepare("SELECT 1 FROM contributions WHERE source=? AND plan=? AND json_extract(payload,'$.attributedSessionId')=? LIMIT 1").get(r.source, r.plan, r.root);
    requireProgress(plan.owner === r.root || plan.linked === 1 || incoming || contributed, "not-found");
    const state = cleanupInstalled(db) ? cleanupState(db, r.source, r.plan) : undefined;
    requireProgress((state?.generation ?? 0) === r.cleanupRev && state?.state !== "deleted", "conflict");
  }
  const format = runFormat(db), installed = format !== null, f = installed ? db.prepare("SELECT * FROM runs_format").get() : undefined;
  const job = installed ? db.prepare("SELECT state,CASE WHEN length(CAST(token AS BLOB))<=80 THEN token END AS token,CASE WHEN length(CAST(reason AS BLOB))<=80 THEN reason END AS reason,length(CAST(token AS BLOB)) AS token_bytes,length(CAST(reason AS BLOB)) AS reason_bytes FROM runs_jobs WHERE source=? AND root=?").get(r.source, r.root) : undefined;
  if (job)
    requireProgress(["pending", "running", "complete", "partial", "failed"].includes(String(job.state)) && (job.token_bytes === null || Number(job.token_bytes) <= 80) && (job.reason_bytes === null || Number(job.reason_bytes) <= 80) && [null, "budget", "capture-disabled", "capture-unavailable"].includes(job.reason) && (job.token === null || identifier2(job.token)), "corrupt");
  const out = { protocolVersion: 2, schemaVersion: 2, storeId: r.storeId, sourceBinding: { ...binding }, source: r.source, root: r.root, plan: r.plan ?? null, cleanupRev: r.cleanupRev ?? null, view: r.view ?? "useful", subagentRuns: installed ? 1 : null, runFormat: format, availability: installed ? "ready" : "unavailable", readAt: now, revision: Number(f?.revision ?? 0), capture: captureState(m.enabled === 1, f, now), recovery: { state: job?.state ?? (installed ? "not-requested" : "unavailable"), reason: job?.reason ?? null, token: job?.token ?? null }, counts: { children: 0, runs: 0, historicalSessions: 0, running: 0, succeeded: 0, failed: 0, interrupted: 0, unknown: 0 }, coverage: { scope: "retained", complete: false, reasons: installed ? [] : ["legacy-unavailable"] }, data: [], nextCursor: null };
  if (!installed)
    return out;
  if (!job || job.state !== "complete")
    out.coverage.reasons.push(job && ["partial", "failed"].includes(String(job.state)) ? "partial-history" : "history-not-reconciled");
  if (f?.loss === 1)
    out.coverage.reasons.push("capture-loss");
  const scope = scopedParents(db, r.source, r.root);
  if (!scope.complete)
    out.coverage.reasons.push("traversal-limit");
  const placeholders = scope.ids.map(() => "?").join(",");
  const where = `source=? AND parent IN (${placeholders})`;
  const args = [r.source, ...scope.ids];
  const scoped = `scoped AS (SELECT r.*,${SUPERSEDED} AS superseded FROM runs_rows r WHERE ${where})`;
  const counts = db.prepare(`WITH ${scoped} SELECT count(DISTINCT child) AS children,sum(message IS NOT NULL) AS runs,sum(message IS NULL) AS history,
    sum(${STATE}='running' AND NOT superseded) AS running,sum(json_extract(payload,'$.ran.state')='succeeded') AS succeeded,
    sum(json_extract(payload,'$.ran.state')='failed') AS failed,sum(json_extract(payload,'$.ran.state')='interrupted') AS interrupted,sum(json_extract(payload,'$.ran.state')='unknown') AS unknown FROM scoped`).get(...args);
  for (const key of ["children", "runs", "running", "succeeded", "failed", "interrupted", "unknown"])
    out.counts[key] = Number(counts[key] ?? 0);
  out.counts.historicalSessions = Number(counts.history ?? 0);
  const live = `(${STATE}='running' AND NOT superseded)`;
  const useful = `coalesce((${live} OR (? IS NOT NULL AND (json_extract(payload,'$.planContext.plan')=? OR json_extract(payload,'$.accepted.plan')=? OR EXISTS(SELECT 1 FROM plans p,json_each(p.snapshot,'$.links') l WHERE p.source=runs_rows.source AND p.id=? AND json_extract(l.value,'$.sessionId')=runs_rows.child)))),0)`;
  const selection = `${out.view === "history" ? "NOT " : ""}${useful}`;
  const identityKey = hash3([r.storeId, binding, r.source, r.root, r.plan ?? null, r.cleanupRev ?? null, out.view]);
  let offset = 0;
  if (r.cursor) {
    requireProgress(Buffer.byteLength(r.cursor) <= RUN_LIMITS.cursorBytes && /^[A-Za-z0-9_-]+$/.test(r.cursor));
    let c;
    try {
      c = JSON.parse(Buffer.from(r.cursor, "base64url").toString("utf8"));
    } catch {
      requireProgress(false);
    }
    requireProgress(obj(c) && Object.keys(c).length === 3 && c.key === identityKey && c.revision === out.revision && integer3(c.offset) && c.offset <= RUN_LIMITS.total, "conflict");
    offset = c.offset;
  }
  const rows = db.prepare(`WITH ${scoped},ranked AS (SELECT *,row_number() OVER child_evidence AS child_rank,first_value(superseded) OVER child_evidence AS replaced FROM scoped
    WINDOW child_evidence AS (PARTITION BY child ORDER BY
      (message IS NOT NULL) DESC,
      CASE WHEN message IS NOT NULL THEN coalesce(json_extract(payload,'$.ran.startedAt'),at) ELSE coalesce(json_extract(payload,'$.ran.endedAt'),json_extract(payload,'$.ran.updatedAt')) END DESC,
      CASE WHEN message IS NOT NULL THEN at ELSE 0 END DESC,
      CASE WHEN message IS NOT NULL THEN coalesce(json_extract(payload,'$.ran.sequence'),-1) ELSE -1 END DESC,
      (json_extract(payload,'$.ran.state')='running') DESC,at DESC,id))
    SELECT CASE WHEN length(CAST(payload AS BLOB))<=4096 THEN payload END AS payload,superseded,
      child IS NOT NULL AND CASE WHEN replaced THEN message IS NULL ELSE child_rank=1 END AS latest
    FROM ranked AS runs_rows WHERE ${selection} ORDER BY ${live} DESC,at DESC,id LIMIT ? OFFSET ?`).all(...args, r.plan ?? null, r.plan ?? null, r.plan ?? null, r.plan ?? null, RUN_LIMITS.page + 1, offset);
  out.data = rows.slice(0, RUN_LIMITS.page).map((v) => ({ ...row(v.payload), latestForChild: v.latest === 1, superseded: v.superseded === 1 }));
  if (r.plan) {
    const snapshot = db.prepare(`SELECT CASE WHEN json_type(snapshot,'$.items')='array' AND json_array_length(snapshot,'$.items')<=1000
      AND json_type(snapshot,'$.links')='array' AND json_array_length(snapshot,'$.links')<=64 THEN
      json_object('revision',json_extract(snapshot,'$.revision'),'links',json_extract(snapshot,'$.links'),
        'items',json((SELECT json_group_array(json_object('id',json_extract(i.value,'$.id'),'kind',json_extract(i.value,'$.kind'),
          'status',json_extract(i.value,'$.status'),'assigneeSessionId',json_extract(i.value,'$.assigneeSessionId')))
          FROM json_each(snapshot,'$.items') i))) END AS snapshot FROM plans WHERE source=? AND id=?`).get(r.source, r.plan);
    requireProgress(typeof snapshot?.snapshot === "string", "corrupt");
    const p = JSON.parse(snapshot.snapshot);
    requireProgress(Array.isArray(p.items) && p.items.length <= 1000 && Array.isArray(p.links) && p.links.length <= 64, "corrupt");
    for (const run of out.data) {
      const linked = p.links.find((l) => l.sessionId === run.childSessionId);
      if (!linked)
        continue;
      requireProgress(Array.isArray(linked.itemIds) && linked.itemIds.length <= 1000, "corrupt");
      const facts = p.items.filter((i) => i.kind === "task" && i.assigneeSessionId === run.childSessionId && linked.itemIds.includes(i.id)).map((i) => ({ id: i.id, status: i.status }));
      run.accepted = { plan: r.plan, revision: p.revision, items: facts.slice(0, 50), omittedItems: Math.max(0, facts.length - 50) };
    }
  }
  for (const run of out.data)
    budgetReadRow(run);
  if (rows.length > RUN_LIMITS.page)
    out.nextCursor = Buffer.from(JSON.stringify({ key: identityKey, revision: out.revision, offset: offset + RUN_LIMITS.page })).toString("base64url");
  out.coverage.complete = out.coverage.reasons.length === 0;
  requireProgress(Buffer.byteLength(JSON.stringify(out)) <= RUN_LIMITS.responseBytes, "corrupt");
  return out;
}
function dismissLoss(db, binding, r, now = Date.now()) {
  requireProgress(obj(r) && Object.keys(r).length === 5 && Object.keys(r).every((k) => ["storeId", "binding", "source", "root", "observedLossSequence"].includes(k)) && integer3(r.observedLossSequence) && r.observedLossSequence > 0);
  const m = identity2(db, binding, r);
  requireProgress(runFormat(db) === 2, "schema");
  const f = db.prepare("SELECT * FROM runs_format WHERE singleton=1").get();
  const coalesced = r.observedLossSequence <= Number(f.dismissed_loss_sequence);
  if (!coalesced) {
    requireProgress(r.observedLossSequence === f.loss_sequence, "conflict");
    requireProgress(integer3(f.revision) && f.revision < Number.MAX_SAFE_INTEGER, "schema");
    db.prepare("UPDATE runs_format SET dismissed_loss_sequence=?,revision=revision+1 WHERE singleton=1").run(r.observedLossSequence);
    f.dismissed_loss_sequence = r.observedLossSequence;
    f.revision++;
  }
  const reply = { protocolVersion: 2, schemaVersion: 2, runFormat: 2, storeId: r.storeId, sourceBinding: { ...binding }, source: r.source, root: r.root, revision: Number(f.revision), readAt: now, capture: captureState(m.enabled === 1, f, now), acknowledgedLossSequence: r.observedLossSequence, coalesced };
  requireProgress(Buffer.byteLength(JSON.stringify(reply)) <= RUN_LIMITS.responseBytes, "corrupt");
  return reply;
}

// shared/run-recovery.ts
function requestReconciliation(db, binding, r) {
  requireProgress(obj(r) && Object.keys(r).every((k) => ["storeId", "binding", "source", "root", "token"].includes(k)));
  identity2(db, binding, r);
  const c = runControl(db);
  requireProgress(c.enabled, "disabled");
  const old = db.prepare("SELECT state,token FROM runs_jobs WHERE source=? AND root=?").get(r.source, r.root);
  if (old && !r.token)
    return { state: String(old.state), coalesced: true };
  if (r.token) {
    requireProgress(identifier2(r.token) && old?.token === r.token && ["partial", "failed"].includes(String(old?.state)), "conflict");
  }
  requireProgress(Number(db.prepare("SELECT count(*) AS n FROM runs_jobs WHERE state IN('pending','running')").get().n) < RUN_LIMITS.jobs, "busy");
  if (!old)
    requireProgress(capacity(db), "busy");
  db.prepare("INSERT INTO runs_jobs VALUES(?,?,?,?,'pending',NULL,NULL,NULL) ON CONFLICT(source,root) DO UPDATE SET request_id=excluded.request_id,generation=excluded.generation,state='pending',claim=NULL,token=NULL,reason=NULL").run(r.source, r.root, randomUUID3(), c.generation);
  bump(db);
  return { state: "pending", coalesced: false };
}
function pendingRecovery(db, source) {
  if (!runControl(db).enabled)
    return null;
  return db.prepare("SELECT root FROM runs_jobs WHERE source=? AND state='pending' ORDER BY rowid LIMIT 1").get(source)?.root ?? null;
}
function recoveryWork(db, j) {
  const r = db.prepare("SELECT CASE WHEN length(CAST(payload AS BLOB))<=4194304 THEN payload END AS payload FROM runs_recovery_work WHERE source=? AND root=?").get(j.source, j.root);
  if (!r)
    return { queue: [{ id: j.root, depth: 0 }], seen: [j.root] };
  requireProgress(typeof r.payload === "string", "corrupt");
  const w = JSON.parse(r.payload);
  requireProgress((w.incomplete === undefined || typeof w.incomplete === "boolean") && Array.isArray(w.queue) && w.queue.length <= RUN_LIMITS.total && Array.isArray(w.seen) && w.seen.length <= RUN_LIMITS.total && w.seen.every(identifier2) && w.queue.every((n) => identifier2(n.id) && integer3(n.depth) && n.depth <= 32 && (n.cursor === undefined || typeof n.cursor === "string" && Buffer.byteLength(n.cursor) <= 4096)), "corrupt");
  return w;
}
function saveRecoveryWork(db, j, w) {
  if (!recoveryAlive(db, j))
    return;
  const payload = JSON.stringify(w);
  requireProgress(Buffer.byteLength(payload) <= 4194304 && w.seen.length <= RUN_LIMITS.total && w.queue.length <= RUN_LIMITS.total, "busy");
  if (!db.prepare("SELECT 1 FROM runs_recovery_work WHERE source=? AND root=?").get(j.source, j.root))
    requireProgress(capacity(db), "busy");
  db.prepare("INSERT INTO runs_recovery_work VALUES(?,?,?) ON CONFLICT(source,root) DO UPDATE SET payload=excluded.payload").run(j.source, j.root, payload);
}
function refreshGapOutcome(db, r, e) {
  const previous = db.prepare("SELECT json_extract(payload,'$._refresh[0]') AS sequence FROM runs_rows WHERE id=?").get(r.id);
  if (integer3(previous?.sequence) && previous.sequence >= e.sequence)
    return;
  const marker = JSON.stringify([e.sequence, 1]);
  if (Number(db.prepare("SELECT length(CAST(json_set(payload,'$._refresh',json(?)) AS BLOB)) AS bytes FROM runs_rows WHERE id=?").get(marker, r.id).bytes) > RUN_LIMITS.dtoBytes)
    return;
  const old = db.prepare("SELECT state FROM runs_jobs WHERE source=? AND root=?").get(r.source, r.parentSessionId);
  if (!old || !["pending", "running"].includes(String(old.state))) {
    if (Number(db.prepare("SELECT count(*) AS n FROM runs_jobs WHERE state IN('pending','running')").get().n) >= RUN_LIMITS.jobs)
      return;
    if (!old && !capacity(db))
      return;
    db.prepare("INSERT INTO runs_jobs VALUES(?,?,?,?,'pending',NULL,NULL,NULL) ON CONFLICT(source,root) DO UPDATE SET request_id=excluded.request_id,generation=excluded.generation,state='pending',claim=NULL,token=NULL,reason=NULL").run(r.source, r.parentSessionId, randomUUID3(), runControl(db).generation);
  }
  if (old?.state !== "running")
    db.prepare("DELETE FROM runs_recovery_work WHERE source=? AND root=?").run(r.source, r.parentSessionId);
  db.prepare("UPDATE runs_rows SET payload=json_set(payload,'$._refresh',json(?)) WHERE id=?").run(marker, r.id);
  bump(db);
}
var LEASE_TAKEOVER_MS = 1e4;
var LEASE_RENEW_MS = 4000;
var recoveryLease = (db, source, directory) => db.prepare("SELECT producer,at FROM runs_recovery_lease WHERE source=? AND location=?").get(source, hash3(directory));
function recoveryMaintenanceDue(db, source, directory, producer, now) {
  if (!runControl(db).enabled)
    return false;
  const lease = recoveryLease(db, source, directory);
  if (!lease)
    return true;
  const age = now - Number(lease.at);
  return lease.producer === producer ? age < 0 || age >= LEASE_RENEW_MS : age >= LEASE_TAKEOVER_MS;
}
function recoveryMaintenance(db, source, directory, producer, now) {
  if (!recoveryMaintenanceDue(db, source, directory, producer, now))
    return;
  const location = hash3(directory), lease = recoveryLease(db, source, directory);
  if (!lease && !capacity(db))
    return;
  if (!lease || lease.producer !== producer) {
    db.prepare("UPDATE runs_jobs SET state='partial',claim=NULL,reason='capture-unavailable',token=? WHERE source=? AND state='running' AND root IN(SELECT id FROM sessions WHERE source=? AND json_extract(actor,'$.directory')=?)").run(randomUUID3(), source, source, directory);
    const roots = db.prepare("SELECT DISTINCT parent FROM runs_rows WHERE source=? AND terminal=0 AND child IS NOT NULL AND parent IN(SELECT id FROM sessions WHERE source=? AND json_extract(actor,'$.directory')=?) LIMIT 64").all(source, source, directory);
    for (const r of roots) {
      const old = db.prepare("SELECT state FROM runs_jobs WHERE source=? AND root=?").get(source, r.parent);
      if (old && ["pending", "running"].includes(String(old.state)))
        continue;
      if (Number(db.prepare("SELECT count(*) AS n FROM runs_jobs WHERE state IN('pending','running')").get().n) >= RUN_LIMITS.jobs)
        break;
      if (!old && !capacity(db))
        break;
      if (old)
        db.prepare("DELETE FROM runs_recovery_work WHERE source=? AND root=?").run(source, r.parent);
      db.prepare("INSERT INTO runs_jobs VALUES(?,?,?,?,'pending',NULL,NULL,NULL) ON CONFLICT(source,root) DO UPDATE SET request_id=excluded.request_id,generation=excluded.generation,state='pending',claim=NULL,token=NULL,reason=NULL").run(source, r.parent, randomUUID3(), runControl(db).generation);
    }
  }
  db.prepare("INSERT INTO runs_recovery_lease VALUES(?,?,?,?) ON CONFLICT(source,location) DO UPDATE SET producer=excluded.producer,at=excluded.at").run(source, location, producer, now);
}
function pendingRecoveryAt(db, source, directory, after, held) {
  if (!runControl(db).enabled)
    return null;
  const row = db.prepare(`SELECT root,request_id,rowid FROM runs_jobs WHERE source=? AND state='pending'
    AND root IN(SELECT id FROM sessions WHERE source=? AND json_extract(actor,'$.directory')=?)
    AND root NOT IN(SELECT value FROM json_each(?))
    ORDER BY (rowid<=?),rowid LIMIT 1`).get(source, source, directory, JSON.stringify(held), after);
  return row ? { root: String(row.root), requestId: String(row.request_id), position: Number(row.rowid) } : null;
}
function claimRecovery(db, source, root, requestId) {
  const c = runControl(db);
  if (!c.enabled)
    return null;
  const r = db.prepare("SELECT request_id,generation FROM runs_jobs WHERE source=? AND root=? AND state='pending'").get(source, root);
  if (!r || r.generation !== c.generation || requestId !== undefined && requestId !== r.request_id)
    return null;
  const claim = randomUUID3();
  db.prepare("UPDATE runs_jobs SET state='running',claim=? WHERE source=? AND root=?").run(claim, source, root);
  db.prepare("UPDATE runs_rows SET payload=json_set(payload,'$._refresh[1]',0) WHERE source=? AND parent=? AND json_extract(payload,'$._refresh[1]')=1").run(source, root);
  bump(db);
  return { source, root, generation: c.generation, claim, requestId: String(r.request_id) };
}
function recoveryAlive(db, j) {
  const c = runControl(db);
  return c.enabled && c.generation === j.generation && !!db.prepare("SELECT 1 FROM runs_jobs WHERE source=? AND root=? AND request_id=? AND claim=? AND state='running'").get(j.source, j.root, j.requestId, j.claim);
}
function publishHistory(db, j, sessions, authorized) {
  if (!recoveryAlive(db, j) || !authorized())
    return false;
  for (const s of sessions)
    publishSession(db, j, s);
  return true;
}
function publishSession(db, j, s) {
  requireProgress(identifier2(s.id) && identifier2(s.parent) && integer3(s.createdAt) && integer3(s.updatedAt) && (s.idleAt === null || integer3(s.idleAt)));
  const recorded = db.prepare("SELECT payload FROM runs_rows WHERE source=? AND child=? AND message IS NOT NULL ORDER BY at DESC LIMIT 2").all(j.source, s.id).map((v) => row(v.payload));
  if (recorded.length) {
    if (s.idleAt === null || s.outcome === null || recorded.some((r) => r.ran.endedAt === s.idleAt && r.ran.state === s.outcome))
      return;
  }
  const id = hash3(["history", j.source, s.id]), existing = db.prepare("SELECT at,payload FROM runs_rows WHERE id=?").get(id);
  if (existing) {
    const previous = row(existing.payload);
    if (previous.parentSessionId !== s.parent || existing.at !== s.createdAt || s.updatedAt <= previous.ran.updatedAt || s.idleAt === null || s.idleAt < s.createdAt || s.idleAt > s.updatedAt || s.idleAt < (previous.ran.endedAt ?? 0) || !["succeeded", "failed", "interrupted"].includes(String(s.outcome)))
      return;
    previous.ran = { ...previous.ran, state: s.outcome, endedAt: s.idleAt, updatedAt: s.updatedAt };
    save(db, previous);
    return;
  }
  if (!capacity(db, { source: j.source, parent: s.parent }))
    return;
  const ended = s.idleAt !== null && s.idleAt >= s.createdAt ? s.idleAt : null;
  const r = { id, kind: "historical-session", source: j.source, parentSessionId: s.parent, childSessionId: s.id, tool: null, agent: metadataString(s.agent, 80), description: metadataString(s.title, 200), dispatch: null, planContext: null, ran: { state: ended !== null && ["succeeded", "failed", "interrupted"].includes(String(s.outcome)) ? s.outcome : "unknown", dispatchState: "historical", startedAt: null, endedAt: ended, updatedAt: s.updatedAt, provenance: "native-session", eventId: null, sequence: null, errorType: null, interruptionReason: null }, claimed: null, accepted: null };
  const payload = JSON.stringify(r);
  if (Buffer.byteLength(payload) > RUN_LIMITS.dtoBytes) {
    loss(db);
    return;
  }
  db.prepare("INSERT INTO runs_rows VALUES(?,?,?,?,NULL,NULL,?,?,?,?)").run(id, j.source, s.parent, s.id, j.generation, Number(["succeeded", "failed", "interrupted"].includes(r.ran.state)), s.createdAt, payload);
  bump(db);
}
function finishRecovery(db, j, state) {
  if (!recoveryAlive(db, j))
    return;
  if (db.prepare("SELECT 1 FROM runs_rows WHERE source=? AND parent=? AND json_extract(payload,'$._refresh[1]')=1 LIMIT 1").get(j.source, j.root)) {
    db.prepare("UPDATE runs_jobs SET request_id=?,state='pending',claim=NULL,token=NULL,reason=NULL WHERE source=? AND root=?").run(randomUUID3(), j.source, j.root);
    db.prepare("DELETE FROM runs_recovery_work WHERE source=? AND root=?").run(j.source, j.root);
    bump(db);
    return;
  }
  db.prepare("UPDATE runs_jobs SET state=?,claim=NULL,token=?,reason=? WHERE source=? AND root=?").run(state, state === "complete" ? null : randomUUID3(), state === "partial" ? "budget" : state === "failed" ? "capture-unavailable" : null, j.source, j.root);
  bump(db);
  if (state === "complete")
    db.prepare("DELETE FROM runs_recovery_work WHERE source=? AND root=?").run(j.source, j.root);
}

// shared/run-observation.ts
function dropCandidateStart(c, id) {
  if (c.start?.id === id) {
    c.start = null;
    c.ambiguous = false;
  }
  if (c.startEvidence)
    delete c.startEvidence[id];
}
function validKey(k) {
  requireProgress([k.source, k.parent, k.message, k.call].every(identifier2));
}
function captureIdentity(db, actor) {
  if (db.prepare("SELECT 1 FROM sessions WHERE source=? AND id=?").get(actor.sourceId, actor.sessionId))
    return;
  const participant = db.prepare(`SELECT 1 FROM plans WHERE source=? AND (json_extract(snapshot,'$.sessionId')=?
    OR EXISTS(SELECT 1 FROM json_each(snapshot,'$.links') l WHERE json_extract(l.value,'$.sessionId')=?))
    UNION ALL SELECT 1 FROM contributions WHERE source=? AND json_extract(payload,'$.attributedSessionId')=? LIMIT 1`).get(actor.sourceId, actor.sessionId, actor.sessionId, actor.sourceId, actor.sessionId);
  if (!participant)
    db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(actor.sourceId, actor.sessionId, JSON.stringify(actor));
}
function associatedPlan(db, actor, at) {
  const visible = cleanupInstalled(db) ? " AND NOT EXISTS(SELECT 1 FROM cleanup_state c WHERE c.source=plans.source AND c.plan=plans.id AND c.state IN('archived','deleted'))" : "";
  const eligible = db.prepare(`SELECT id,revision FROM plans WHERE source=? AND json_extract(snapshot,'$.lifecycle')='active'${visible} AND
    (json_extract(snapshot,'$.sessionId')=? OR EXISTS(SELECT 1 FROM json_each(snapshot,'$.links') l WHERE json_extract(l.value,'$.sessionId')=? AND json_array_length(json_extract(l.value,'$.itemIds'))>0)) LIMIT 3`).all(actor.sourceId, actor.sessionId, actor.sessionId);
  if (eligible.length >= 3)
    return null;
  const incoming = db.prepare(`SELECT json_extract(payload,'$.planContext.plan') AS plan FROM runs_rows r WHERE source=? AND child=? AND terminal=0 AND json_extract(payload,'$.ran.state')='running' AND json_extract(payload,'$.planContext.plan') IS NOT NULL
    AND (SELECT loss FROM runs_format)=0 AND NOT EXISTS(SELECT 1 FROM runs_candidates c WHERE c.source=r.source AND c.child=r.child AND json_extract(c.payload,'$.start.at')!=json_extract(r.payload,'$.ran.startedAt')) LIMIT 2`).all(actor.sourceId, actor.sessionId);
  if (incoming.length === 1) {
    const plan = db.prepare("SELECT id,revision FROM plans WHERE source=? AND id=? AND json_extract(snapshot,'$.lifecycle')='active'").get(actor.sourceId, String(incoming[0].plan));
    if (plan && (!cleanupInstalled(db) || !["archived", "deleted"].includes(String(cleanupState(db, actor.sourceId, String(plan.id))?.state))))
      eligible.push(plan);
  }
  const unique = new Map(eligible.map((r) => [String(r.id), r]));
  const only = [...unique.values()][0];
  return unique.size === 1 ? { plan: String(only.id), revision: Number(only.revision), observedAt: at } : null;
}
function beforeRun(db, k, actor, tool, input, at, epoch = observationEpoch(db)) {
  validKey(k);
  requireProgress(integer3(at) && integer3(epoch));
  const control = runControl(db);
  if (!control.enabled)
    return;
  requireProgress(actor.verifiedSource && actor.sourceId === k.source && actor.sessionId === k.parent && actor.ancestry !== null, "binding");
  requireProgress(db.prepare("SELECT verified FROM sources WHERE id=?").get(k.source)?.verified === 1, "binding");
  const id = keyId(k);
  if (db.prepare("SELECT 1 FROM runs_rows WHERE id=?").get(id))
    return;
  if (!capacity(db, k))
    return;
  const i = obj(input) ? input : {};
  const label = tool === "subagent" ? dispatchLabel(i.description) : null;
  let intent = tool === "subagent" ? activeIntent(db, k.source, k.parent) ?? (label === null ? null : activeIntent(db, k.source, k.parent, label)) : null;
  if (intent?.request.label !== undefined) {
    const cleanup = cleanupInstalled(db) ? cleanupState(db, k.source, intent.request.plan) : undefined;
    const replay = db.prepare(`SELECT 1 FROM receipts WHERE source=? AND json_type(receipt,'$.labelledDelegation.dispatchId')='text'
      AND json_extract(receipt,'$.labelledDelegation.dispatchId')=? LIMIT 1`).get(k.source, id);
    if (intent.request.label !== label || labelledFenceReason(intent, control.generation, Number(cleanup?.generation ?? 0)) || replay)
      intent = null;
  }
  const r = { id, kind: "dispatch", source: k.source, parentSessionId: k.parent, childSessionId: null, tool, agent: metadataString(i.agent, 80), description: metadataString(i.description ?? i.title, 200), dispatch: { messageId: k.message, callId: k.call, at }, planContext: intent && !intent.dispatch ? { plan: intent.request.plan, revision: intent.request.rev, observedAt: at } : associatedPlan(db, actor, at), ran: { state: "unknown", dispatchState: "pending", startedAt: null, endedAt: null, updatedAt: at, provenance: "dispatch", eventId: null, sequence: null, errorType: null, interruptionReason: null }, claimed: null, accepted: null };
  const payload = JSON.stringify({ ...r, _epoch: epoch });
  if (Buffer.byteLength(payload) > RUN_LIMITS.dtoBytes) {
    runCaptureUnavailable(db);
    return;
  }
  db.prepare("INSERT INTO runs_rows VALUES(?,?,?,?,?,?,?,?,?,?)").run(id, k.source, k.parent, null, k.message, k.call, control.generation, 0, at, payload);
  if (intent && !intent.dispatch) {
    if (intent.request.label === undefined)
      db.prepare("UPDATE runs_intents SET dispatch=? WHERE source=? AND parent=? AND dispatch IS NULL").run(id, k.source, k.parent);
    else
      db.prepare("UPDATE delegation_labels SET dispatch=? WHERE source=? AND parent=? AND label=? AND dispatch IS NULL").run(id, k.source, k.parent, intent.request.label);
    intentDisposition(db, intent, "reserved", undefined, id);
  }
  captureIdentity(db, actor);
  bump(db);
}
function saveCandidate(db, source, child, c, generation = runControl(db).generation) {
  const payload = JSON.stringify(c);
  if (Buffer.byteLength(payload) > RUN_LIMITS.dtoBytes) {
    db.prepare("DELETE FROM runs_candidates WHERE source=? AND child=?").run(source, child);
    runCaptureUnavailable(db);
    return false;
  }
  db.prepare("INSERT INTO runs_candidates VALUES(?,?,?,?) ON CONFLICT(source,child) DO UPDATE SET generation=excluded.generation,payload=excluded.payload").run(source, child, generation, payload);
  return true;
}
var verifiedRootIdentity = `json_extract(s.actor,'$.verifiedSource')=1
  AND json_extract(s.actor,'$.sourceId')=s.source AND json_extract(s.actor,'$.sessionId')=s.id
  AND json_type(s.actor,'$.parentId')='null' AND json_type(s.actor,'$.ancestry')='array'
  AND json_array_length(s.actor,'$.ancestry')=0`;
function adopt(db, r, c) {
  if (!r.dispatch || !r.childSessionId || !c.start || c.ambiguous || c.start.at < r.dispatch.at)
    return false;
  if (r.ran.startedAt !== null && r.ran.startedAt !== c.start.at)
    return false;
  if (r.ran.startedAt === null) {
    const generation = runControl(db).generation;
    const stored = db.prepare("SELECT generation,json_extract(payload,'$._epoch') AS epoch FROM runs_rows WHERE id=?").get(r.id);
    if (stored?.generation !== generation || !integer3(stored.epoch) || !factContinuity([stored.epoch], eventEpochs(c, "start")))
      return false;
    const staged = candidate(db, r.source, r.childSessionId);
    if (staged && candidateStarts(staged).some((s) => s.event.sequence < c.start.sequence && s.event.at >= r.dispatch.at && !db.prepare("SELECT 1 FROM runs_rows WHERE source=? AND child=? AND json_extract(payload,'$._startEvent[0]')=? LIMIT 1").get(r.source, r.childSessionId, s.event.id)))
      return false;
    if (db.prepare("SELECT 1 FROM runs_rows WHERE source=? AND parent=? AND id!=? AND generation=? AND json_extract(payload,'$._epoch')=? AND child IS NULL AND json_extract(payload,'$.tool')='subagent' AND json_extract(payload,'$.ran.dispatchState')='pending' AND at<=? LIMIT 1").get(r.source, r.parentSessionId, r.id, generation, stored.epoch, c.start.at))
      return false;
    if (db.prepare(`SELECT 1 FROM (SELECT terminal,at,generation,json_extract(payload,'$._epoch') AS epoch,json_extract(payload,'$.ran.startedAt') AS started,
      coalesce(json_extract(payload,'$._startEvent[1]'),CASE WHEN json_extract(payload,'$.ran.state')='running' THEN json_extract(payload,'$.ran.sequence') END) AS sequence
      FROM runs_rows WHERE source=? AND child=? AND message IS NOT NULL AND id!=?)
       WHERE (terminal=0 AND generation=? AND epoch=? AND started IS NULL AND at<=?) OR sequence=? OR (sequence>? AND started<?) OR (sequence<? AND started>?) LIMIT 1`).get(r.source, r.childSessionId, r.id, generation, stored.epoch, c.start.at, c.start.sequence, c.start.sequence, c.start.at, c.start.sequence, c.start.at))
      return false;
  }
  const e = c.end && c.end.sequence > c.start.sequence && c.end.at >= c.start.at ? c.end : c.start;
  if (e !== c.start && !factContinuity(eventEpochs(c, "start"), eventEpochs(c, "end"), c.start.sequence, e.sequence)) {
    loss(db);
    return false;
  }
  if (r.ran.endedAt !== null) {
    if (e === c.start || e.sequence >= Number(r.ran.sequence))
      return false;
  } else if (r.ran.sequence !== null && e.sequence <= r.ran.sequence) {
    attachClaim(db, r);
    return false;
  }
  return recomputeInterval(db, r, c.start, e === c.start ? null : e, { start: eventEpochs(c, "start"), end: eventEpochs(c, "end") }).saved ? "saved" : "dropped";
}
function recomputeInterval(db, r, start, end, evidence) {
  const next = nextStart(db, start);
  const wrongOwner = end && (end.sequence <= start.sequence || next && end.sequence >= next.sequence);
  const badClock = next && next.at < start.at || end && (end.at < start.at || !wrongOwner && next && end.at > next.at);
  if (badClock)
    loss(db);
  const displaced = end && (wrongOwner || badClock) ? end : null;
  if (displaced)
    end = null;
  const e = end ?? start;
  const state = !end && r.ran.startedAt !== null && r.ran.state === "unknown" ? "unknown" : e.state;
  r.ran = { ...r.ran, state, startedAt: start.at, endedAt: end?.at ?? null, updatedAt: e.at, provenance: "native-event", eventId: e.id, sequence: e.sequence, errorType: e.errorType, interruptionReason: e.interruptionReason };
  return { saved: saveFacts(db, r, start, evidence), displaced };
}
function provenEnd(r) {
  return r.childSessionId && r.ran.endedAt !== null && r.ran.eventId && r.ran.sequence !== null && ["succeeded", "failed", "interrupted"].includes(r.ran.state) ? { source: r.source, child: r.childSessionId, id: r.ran.eventId, sequence: r.ran.sequence, at: r.ran.endedAt, state: r.ran.state, errorType: r.ran.errorType, interruptionReason: r.ran.interruptionReason } : null;
}
function routeTerminal(db, e, observed) {
  const rows = db.prepare(`SELECT payload,generation,json_extract(payload,'$._epoch') AS epoch,coalesce(json_extract(payload,'$._startEvent[1]'),CASE WHEN json_extract(payload,'$.ran.state')='running' THEN json_extract(payload,'$.ran.sequence') END) AS sequence
    FROM runs_rows WHERE source=? AND child=? AND message IS NOT NULL AND sequence<? ORDER BY sequence DESC LIMIT 2`).all(e.source, e.child, e.sequence);
  const r = rows[0] && row(rows[0].payload), start = r && provenStart(db, r);
  if (!r || !start)
    return { handled: false };
  if (rows[1]?.sequence === start.sequence) {
    loss(db);
    return { handled: false };
  }
  const pending = candidate(db, e.source, e.child)?.start;
  if (pending && pending.sequence > start.sequence && pending.sequence < e.sequence) {
    if (pending.at > e.at)
      loss(db);
    else if (r.ran.endedAt === null)
      refreshGapOutcome(db, r, e);
    return { handled: false };
  }
  const next = nextStart(db, start);
  if (next && next.sequence <= e.sequence) {
    loss(db);
    return { handled: false };
  }
  if (e.at < start.at || next && (next.at < start.at || e.at > next.at)) {
    loss(db);
    return { handled: false };
  }
  const prior = provenEnd(r);
  if (prior?.sequence === e.sequence) {
    if (prior.id !== e.id) {
      loss(db);
      return { handled: false };
    }
    const known = runEventEpochs(db, r, "end"), merged = mergeEpochs(db, known, observed);
    if (merged.length !== known.length)
      save(db, r, undefined, undefined, { end: merged });
    return { handled: true };
  }
  if (prior && prior.sequence < e.sequence)
    return { handled: false };
  const startEpochs = runEventEpochs(db, r, "start");
  if (!factContinuity(rows[0].generation === runControl(db).generation ? startEpochs : [], observed, start.sequence, e.sequence)) {
    if (r.ran.endedAt === null && r.ran.state !== "unknown") {
      r.ran.state = "unknown";
      saveFacts(db, r, start);
    }
    refreshGapOutcome(db, r, e);
    loss(db);
    return { handled: false };
  }
  const priorEpochs = prior ? runEventEpochs(db, r, "end") : undefined;
  const applied = adopt(db, r, { start, end: e, startEpochs, endEpochs: observed });
  return applied ? { handled: true, ...applied === "saved" && prior ? { displaced: prior, displacedEpochs: priorEpochs } : {} } : { handled: false };
}
function correlate(db, source, child) {
  const c = candidate(db, source, child);
  if (!c)
    return;
  for (const evidence of candidateStarts(c)) {
    const { event: start, epochs } = evidence;
    if (evidence.ambiguous)
      continue;
    const owners = epochs.length ? db.prepare(`SELECT payload FROM runs_rows WHERE source=? AND child=? AND generation=? AND json_extract(payload,'$._epoch') IN (${epochs.map(() => "?").join(",")}) AND message IS NOT NULL AND terminal=0
      AND json_extract(payload,'$.ran.startedAt') IS NULL AND at<=? LIMIT 2`).all(source, child, runControl(db).generation, ...epochs, start.at) : [];
    if (owners.length === 1 && adopt(db, row(owners[0].payload), { start, end: null, startEpochs: epochs }))
      dropCandidateStart(c, start.id);
  }
  while (c.end) {
    const routed = routeTerminal(db, c.end, eventEpochs(c, "end"));
    if (!routed.handled)
      break;
    c.end = routed.displaced ?? null;
    c.endEpochs = routed.displacedEpochs;
    c.endEpoch = undefined;
  }
  if (!candidateStarts(c).length && !c.end)
    db.prepare("DELETE FROM runs_candidates WHERE source=? AND child=?").run(source, child);
  else
    saveCandidate(db, source, child, c);
}
function afterRun(db, k, generation, child, disposition) {
  validKey(k);
  const c = runControl(db);
  if (!c.enabled || c.generation !== generation)
    return;
  const stored = db.prepare("SELECT generation,payload FROM runs_rows WHERE id=?").get(keyId(k));
  if (!stored || stored.generation !== generation)
    return;
  const r = row(stored.payload);
  if (r.ran.dispatchState !== "pending" && !(r.ran.dispatchState === "unconfirmed" && r.childSessionId === null && child)) {
    if (child && r.childSessionId !== child.sessionId)
      loss(db);
    return;
  }
  if (child) {
    const parent = db.prepare("SELECT actor FROM sessions WHERE source=? AND id=?").get(k.source, k.parent);
    requireProgress(parent && typeof parent.actor === "string", "binding");
    const actor = JSON.parse(parent.actor);
    requireProgress(r.tool === "subagent" && child.verifiedSource && child.sourceId === k.source && identifier2(child.sessionId) && child.parentId === k.parent && child.ancestry?.[0] === k.parent && child.directory === actor.directory && child.projectId === actor.projectId, "binding");
    r.childSessionId = child.sessionId;
  }
  r.ran.dispatchState = disposition;
  if (!save(db, r))
    return;
  if (child)
    captureIdentity(db, child);
  for (const other of db.prepare("SELECT DISTINCT child FROM runs_rows WHERE source=? AND parent=? AND child IS NOT NULL AND terminal=0 LIMIT 1024").all(k.source, k.parent))
    correlate(db, k.source, String(other.child));
}
function observeExecution(db, e, epoch = observationEpoch(db)) {
  const control = runControl(db);
  if (!control.enabled)
    return;
  requireProgress(integer3(epoch) && identifier2(e.source) && identifier2(e.child) && identifier2(e.id) && integer3(e.sequence) && integer3(e.at) && ["running", "succeeded", "failed", "interrupted"].includes(e.state), "invalid");
  e = { source: e.source, child: e.child, id: e.id, sequence: e.sequence, at: e.at, state: e.state, errorType: e.state === "failed" ? safeErrorType(e.errorType) : null, interruptionReason: e.state === "interrupted" && ["user", "shutdown", "superseded", "inactivity"].includes(String(e.interruptionReason)) ? e.interruptionReason : e.state === "interrupted" ? "unknown" : null };
  if (e.state === "failed" || e.state === "interrupted") {
    for (const pending of db.prepare("SELECT payload FROM runs_rows WHERE source=? AND parent=? AND child IS NULL AND at<=? AND json_extract(payload,'$.ran.dispatchState')='pending' LIMIT 1024").all(e.source, e.child, e.at)) {
      const r = row(pending.payload), i = reservedById(db, e.source, e.child, r.id);
      r.ran.dispatchState = "unconfirmed";
      save(db, r);
      if (i)
        settleIntent(db, i, undefined, "parent-execution-ended");
    }
  }
  if (db.prepare(`SELECT 1 FROM sessions s WHERE s.source=? AND s.id=? AND ${verifiedRootIdentity}`).get(e.source, e.child)) {
    db.prepare("DELETE FROM runs_candidates WHERE source=? AND child=?").run(e.source, e.child);
    return;
  }
  const c = candidate(db, e.source, e.child) ?? { start: null, end: null };
  let refine;
  let routed = false;
  if (e.state !== "running") {
    const result = routeTerminal(db, e, [epoch]);
    routed = result.handled;
    if (routed) {
      if (c.end?.sequence === e.sequence)
        c.end = null;
      if (result.displaced && (!c.end || result.displaced.sequence > c.end.sequence)) {
        c.end = result.displaced;
        c.endEpochs = result.displacedEpochs;
        c.endEpoch = undefined;
      }
    }
  } else {
    const retained = db.prepare(`SELECT payload FROM runs_rows WHERE source=? AND child=? AND message IS NOT NULL AND
      coalesce(json_extract(payload,'$._startEvent[1]'),CASE WHEN json_extract(payload,'$.ran.state')='running' THEN json_extract(payload,'$.ran.sequence') END)=? LIMIT 1`).get(e.source, e.child, e.sequence);
    if (retained) {
      const r = row(retained.payload), proof = provenStart(db, r);
      if (proof.id !== e.id || proof.at !== e.at) {
        loss(db);
        return;
      }
      const known = runEventEpochs(db, r, "start"), merged = mergeEpochs(db, known, [epoch]);
      if (merged.length !== known.length)
        save(db, r, undefined, undefined, { start: merged });
      correlate(db, e.source, e.child);
      return;
    }
    const previous = db.prepare(`SELECT payload,coalesce(json_extract(payload,'$._startEvent[1]'),CASE WHEN json_extract(payload,'$.ran.state')='running' THEN json_extract(payload,'$.ran.sequence') END) AS sequence
      FROM runs_rows WHERE source=? AND child=? AND message IS NOT NULL AND sequence<? ORDER BY sequence DESC LIMIT 2`).all(e.source, e.child, e.sequence);
    if (previous[0] && previous[1]?.sequence !== previous[0].sequence)
      refine = row(previous[0].payload);
    else if (previous.length > 1)
      loss(db);
    if (!refine && db.prepare(`SELECT 1 FROM runs_rows WHERE source=? AND child=? AND json_extract(payload,'$.ran.startedAt')>?
      AND coalesce(json_extract(payload,'$._startEvent[1]'),CASE WHEN json_extract(payload,'$.ran.state')='running' THEN json_extract(payload,'$.ran.sequence') END)>? LIMIT 1`).get(e.source, e.child, e.at, e.sequence) && !db.prepare(`SELECT 1 FROM runs_rows WHERE source=? AND terminal=0 AND at<=? AND json_extract(payload,'$.ran.startedAt') IS NULL
        AND (child=? OR (child IS NULL AND json_extract(payload,'$.tool')='subagent')) LIMIT 1`).get(e.source, e.at, e.child)) {
      correlate(db, e.source, e.child);
      return;
    }
  }
  if (!routed) {
    const archived = e.state === "running" && c.startEvidence && Object.hasOwn(c.startEvidence, e.id) ? c.startEvidence[e.id] : undefined;
    const duplicate = e.state === "running" ? c.start?.id === e.id || !!archived : c.end?.id === e.id;
    if (duplicate) {
      const stored = e.state === "running" ? archived?.event ?? c.start : c.end;
      if (stored.sequence !== e.sequence || stored.at !== e.at || stored.state !== e.state) {
        loss(db);
        return;
      }
      if (archived)
        archived.epochs = mergeEpochs(db, archived.epochs, [epoch]);
      else if (e.state === "running")
        c.startEpochs = mergeEpochs(db, eventEpochs(c, "start"), [epoch]);
      else
        c.endEpochs = mergeEpochs(db, eventEpochs(c, "end"), [epoch]);
    } else {
      const latest = Math.max(c.start?.sequence ?? -1, c.end?.sequence ?? -1);
      if (e.state !== "running" && e.sequence <= latest)
        return;
      if (e.state === "running") {
        if (c.start && e.sequence < c.start.sequence) {
          c.startEvidence ??= Object.create(null);
          c.startEvidence[e.id] = { event: e, epochs: [epoch] };
        } else {
          if (c.start) {
            c.startEvidence ??= Object.create(null);
            c.startEvidence[c.start.id] = { event: c.start, epochs: eventEpochs(c, "start"), ambiguous: c.ambiguous };
          }
          if (c.start && !eventEpochs(c, "start").includes(epoch)) {
            c.start = e;
            c.end = c.end && c.end.sequence > e.sequence ? c.end : null;
            c.ambiguous = false;
            loss(db);
          } else if (c.start && c.end) {
            if (e.sequence > c.end.sequence)
              c.end = null;
            c.start = e;
            c.ambiguous = false;
          } else if (!c.start)
            c.start = e;
          else {
            c.ambiguous = true;
            if (c.startEvidence)
              for (const s of Object.values(c.startEvidence))
                s.ambiguous = true;
            c.start = e;
            c.end = null;
          }
          c.startEpoch = epoch;
          c.startEpochs = [epoch];
        }
      } else {
        c.end = e;
        c.endEpoch = epoch;
        c.endEpochs = [epoch];
      }
    }
  }
  if (!candidateStarts(c).length && !c.end) {
    db.prepare("DELETE FROM runs_candidates WHERE source=? AND child=?").run(e.source, e.child);
    return;
  }
  if (!candidate(db, e.source, e.child) && Number(db.prepare("SELECT count(*) AS n FROM runs_candidates").get().n) >= RUN_LIMITS.candidates) {
    const victim = db.prepare(`SELECT c.source,c.child,coalesce((${verifiedRootIdentity}),0) AS root,
      coalesce((c.source=? AND json_extract(c.payload,'$.end.state') IN ('succeeded','failed','interrupted')
        AND json_type(c.payload,'$.end.at')='integer' AND json_extract(c.payload,'$.end.at')<?),0) AS stale
      FROM runs_candidates c LEFT JOIN sessions s ON s.source=c.source AND s.id=c.child WHERE NOT EXISTS
      (SELECT 1 FROM runs_rows r WHERE r.source=c.source AND r.child=c.child AND r.message IS NOT NULL AND r.terminal=0)
      ORDER BY root DESC,stale DESC,c.rowid LIMIT 1`).get(e.source, e.at - RUN_LIMITS.candidateAdoptionMs);
    if (!victim) {
      runCaptureUnavailable(db);
      return observationEpoch(db);
    }
    if (!victim.root && !victim.stale) {
      runCaptureUnavailable(db);
      epoch = observationEpoch(db);
      if (e.state === "running") {
        c.startEpoch = epoch;
        c.startEpochs = [epoch];
      } else {
        c.endEpoch = epoch;
        c.endEpochs = [epoch];
      }
    }
    db.prepare("DELETE FROM runs_candidates WHERE source=? AND child=?").run(victim.source, victim.child);
  }
  const project = (v) => v ? { source: e.source, child: e.child, id: v.id, sequence: v.sequence, at: v.at, state: v.state, errorType: v.state === "failed" ? safeErrorType(v.errorType) : null, interruptionReason: v.state === "interrupted" && ["user", "shutdown", "superseded", "inactivity"].includes(String(v.interruptionReason)) ? v.interruptionReason : v.state === "interrupted" ? "unknown" : null } : null;
  const safe = { start: project(c.start), end: project(c.end), startEpochs: c.start ? eventEpochs(c, "start") : undefined, endEpochs: c.end ? eventEpochs(c, "end") : undefined, startEvidence: c.startEvidence ? Object.fromEntries(Object.entries(c.startEvidence).map(([id, s]) => [id, { event: project(s.event), epochs: epochList(s.epochs), ambiguous: s.ambiguous ?? false }])) : undefined, ambiguous: c.ambiguous ?? false };
  if (!saveCandidate(db, e.source, e.child, safe, control.generation))
    return observationEpoch(db);
  if (refine) {
    const start = provenStart(db, refine);
    const endEpochs = runEventEpochs(db, refine, "end");
    const refined = recomputeInterval(db, refine, start, provenEnd(refine));
    if (!refined.saved) {
      db.prepare("DELETE FROM runs_candidates WHERE source=? AND child=?").run(e.source, e.child);
      return observationEpoch(db);
    }
    const displaced = refined.displaced;
    if (displaced) {
      const held = candidate(db, e.source, e.child);
      if (!held.end || displaced.sequence > held.end.sequence) {
        held.end = displaced;
        held.endEpochs = endEpochs;
        held.endEpoch = undefined;
      } else if (displaced.sequence !== held.end.sequence)
        loss(db);
      if (!saveCandidate(db, e.source, e.child, held))
        return observationEpoch(db);
    }
  }
  correlate(db, e.source, e.child);
  return epoch;
}
// shared/delegation-validation.ts
var DELEGATION_PROOF_LIMITS = { snapshots: DIGEST_LIMITS.snapshots, bytes: DIGEST_LIMITS.bytes };
function plan(value, source, id, revision, owner) {
  const p = value;
  requireProgress(validateDigestSnapshot(p, source, id, revision), "conflict");
  requireProgress(p.sessionId === owner && typeof p.directory === "string" && p.directory.length <= 4096 && (p.projectId === undefined || typeof p.projectId === "string") && Array.isArray(p.links) && p.links.length <= 64, "conflict");
  requireProgress(p.lifecycle === "active", "closed");
  const sessions = new Set, assigned = new Map;
  const items = new Map(p.items.map((i) => [i.id, i]));
  for (const link of p.links) {
    requireProgress(link && identifier2(link.sessionId) && link.sessionId !== owner && !sessions.has(link.sessionId) && Array.isArray(link.itemIds) && link.itemIds.length > 0 && link.itemIds.length <= 1000, "conflict");
    sessions.add(link.sessionId);
    for (const id of link.itemIds) {
      requireProgress(identifier2(id) && !assigned.has(id) && items.get(id)?.kind === "task" && items.get(id)?.assigneeSessionId === link.sessionId, "conflict");
      assigned.set(id, link.sessionId);
    }
  }
  for (const item of p.items)
    if (item.assigneeSessionId !== undefined)
      requireProgress(identifier2(item.assigneeSessionId) && assigned.get(item.id) === item.assigneeSessionId, "conflict");
  return p;
}
function taskFacts(item, p) {
  const copy = { ...item };
  if (copy.blocker !== undefined) {
    requireProgress(item.kind === "task" && item.status === "blocked" && validBlockerAnnotation(copy.blocker, p.revision), "conflict");
    copy.blocker = { ...copy.blocker, validAtRevision: 0 };
  }
  if (copy.assignmentBinding !== undefined) {
    requireProgress(currentBinding(copy.assignmentBinding, p, item.id), "conflict");
    copy.assignmentBinding = { ...copy.assignmentBinding, validAtRevision: 0 };
  }
  return canonical(copy);
}
function disjointLink(previous, next, c, assigned) {
  requireProgress(c.mode === "direct" && c.reporterSessionId === previous.sessionId && c.attributedSessionId === previous.sessionId, "conflict");
  const oldLinks = new Map(previous.links.map((l) => [l.sessionId, l]));
  const newLinks = new Map(next.links.map((l) => [l.sessionId, l]));
  const changed = [...new Set([...oldLinks.keys(), ...newLinks.keys()])].filter((id) => canonical(oldLinks.get(id) ?? null) !== canonical(newLinks.get(id) ?? null));
  requireProgress(changed.length === 1, "conflict");
  const child = changed[0], oldLink = oldLinks.get(child), newLink = newLinks.get(child);
  const { itemIds: _old, ...oldFacts } = oldLink ?? { sessionId: child, itemIds: [] };
  const { itemIds: _new, ...newFacts } = newLink ?? { sessionId: child, itemIds: [] };
  requireProgress(canonical(oldFacts) === canonical(newFacts), "conflict");
  const scope = new Set([...oldLink?.itemIds ?? [], ...newLink?.itemIds ?? []]);
  requireProgress(scope.size > 0 && assigned.every((id) => !scope.has(id)), "conflict");
  requireProgress(canonical(next.links) === canonical([...previous.links.filter((l) => l.sessionId !== child), ...newLink ? [newLink] : []]), "conflict");
  const bound = next.items.filter((i) => i.assignmentBinding?.boundRevision === next.revision);
  if (bound.length) {
    requireProgress(bound.length <= 50 && next.reportedAt === previous.reportedAt && canonical(next.document) === canonical(previous.document), "conflict");
    const first = bound[0].assignmentBinding;
    for (const item of bound) {
      const b = item.assignmentBinding;
      requireProgress(currentBinding(b, next, item.id) && b.childSessionId === child && b.boundAt === c.reportedAt && b.messageId === first.messageId && b.callId === first.callId && b.observedAt === first.observedAt && previous.items.find((i) => i.id === item.id)?.assigneeSessionId === undefined, "conflict");
    }
    requireProgress(newLink && newLink.itemIds.length === (oldLink?.itemIds.length ?? 0) + bound.length && (oldLink?.itemIds ?? []).every((id, index) => newLink.itemIds[index] === id) && bound.every((i) => newLink.itemIds.includes(i.id)), "conflict");
  } else
    requireProgress(c.reportedAt === next.reportedAt, "conflict");
  for (let index = 0;index < previous.items.length; index++) {
    const a = previous.items[index], b = next.items[index];
    taskFacts(a, previous);
    const expected = structuredClone(a);
    if (scope.has(a.id)) {
      if (newLink?.itemIds.includes(a.id))
        expected.assigneeSessionId = child;
      else
        delete expected.assigneeSessionId;
      if (!bound.length)
        delete expected.assignmentBinding;
      else if (bound.some((i) => i.id === a.id))
        expected.assignmentBinding = b.assignmentBinding;
    }
    if (expected.blocker)
      expected.blocker.validAtRevision = next.revision;
    if (expected.assignmentBinding)
      expected.assignmentBinding.validAtRevision = next.revision;
    requireProgress(taskFacts(expected, next) === taskFacts(b, next), "conflict");
  }
}
function delegationRevision(db, binding, intent, budget) {
  const r = parseRequest(intent.request), source = intent.caller.sourceId, owner = intent.caller.sessionId;
  requireProgress(r.op === "delegate" && r.assign.length > 0 && identifier2(source) && identifier2(owner), "conflict");
  const receipt = db.prepare("SELECT payload_hash FROM receipts WHERE source=? AND plan=? AND oid=?").get(source, r.plan, r.oid);
  requireProgress(receipt?.payload_hash === createHash5("sha256").update(canonical([r, source, owner])).digest("hex"), "conflict");
  requireProgress(binding.verified && binding.sourceId === source && db.prepare("SELECT verified FROM sources WHERE id=?").get(source)?.verified === 1, "source-unverified");
  const control = runControl(db);
  requireProgress(control.enabled && control.generation === intent.generation, "disabled");
  const cleanup = cleanupInstalled(db) ? cleanupState(db, source, r.plan) : undefined;
  requireProgress(cleanup?.state !== "deleted", "not-found");
  requireProgress(cleanup?.state !== "archived", "closed");
  let bytes = 0;
  const admit = (text) => {
    requireProgress(typeof text === "string", "conflict");
    bytes += Buffer.byteLength(text);
    if (budget) {
      budget.remaining -= Buffer.byteLength(text);
      requireProgress(budget.remaining >= 0, "busy");
    }
    requireProgress(bytes <= DELEGATION_PROOF_LIMITS.bytes, "conflict");
    try {
      return JSON.parse(text);
    } catch {
      requireProgress(false, "conflict");
    }
  };
  const live = db.prepare("SELECT revision,CASE WHEN length(CAST(snapshot AS BLOB))<=? THEN snapshot END AS snapshot FROM plans WHERE source=? AND id=?").get(DELEGATION_PROOF_LIMITS.bytes, source, r.plan);
  requireProgress(live, "not-found");
  const revision = Number(live.revision);
  const current = plan(admit(live.snapshot), source, r.plan, revision, owner);
  requireProgress(r.assign.every((id) => current.items.some((i) => i.id === id && i.kind === "task" && i.assigneeSessionId === undefined)), "assignment");
  if (revision === r.rev)
    return revision;
  requireProgress(revision > r.rev && revision - r.rev < DELEGATION_PROOF_LIMITS.snapshots, "conflict");
  const snapshot = db.prepare("SELECT CASE WHEN length(CAST(snapshot AS BLOB))<=? THEN snapshot END AS snapshot FROM revisions WHERE source=? AND plan=? AND revision=?");
  const contribution = db.prepare("SELECT CASE WHEN length(CAST(payload AS BLOB))<=? THEN payload END AS payload FROM contributions WHERE source=? AND plan=? AND revision=?");
  let previous;
  for (let rev = r.rev;rev <= revision; rev++) {
    const next = plan(admit(snapshot.get(DELEGATION_PROOF_LIMITS.bytes - bytes, source, r.plan, rev)?.snapshot), source, r.plan, rev, owner);
    requireProgress(next.structuralRevision === current.structuralRevision, "conflict");
    if (previous) {
      const c = admit(contribution.get(DELEGATION_PROOF_LIMITS.bytes - bytes, source, r.plan, rev)?.payload);
      requireProgress(c && c.revision === rev && identifier2(c.reporterSessionId) && identifier2(c.attributedSessionId) && ["direct", "parent-relay"].includes(c.mode) && typeof c.reportedAt === "string" && Array.isArray(c.itemIds) && c.itemIds.length <= 50 && new Set(c.itemIds).size === c.itemIds.length && c.itemIds.every((id) => identifier2(id) && !r.assign.includes(id) && next.items.some((i) => i.id === id && i.kind === "task")), "conflict");
      requireProgress(c.mode === "direct" ? c.reporterSessionId === c.attributedSessionId : c.reporterSessionId === owner && c.attributedSessionId !== owner, "conflict");
      if (c.attributedSessionId !== owner)
        requireProgress(previous.links.some((l) => l.sessionId === c.attributedSessionId && c.itemIds.every((id) => l.itemIds.includes(id))), "conflict");
      const { revision: _a, reportedAt: _b, items: _c, document: _d, links: _q, ...before } = previous;
      const { revision: _e, reportedAt: _f, items: _g, document: _h, links: _r, ...after } = next;
      requireProgress(canonical(before) === canonical(after) && previous.reportedAt <= next.reportedAt && previous.items.length === next.items.length, "conflict");
      if (c.itemIds.length === 0)
        disjointLink(previous, next, c, r.assign);
      else {
        requireProgress(c.reportedAt === next.reportedAt && canonical(previous.links) === canonical(next.links), "conflict");
        for (let index = 0;index < previous.items.length; index++) {
          const a = previous.items[index], b = next.items[index];
          const { status: _i, reporterSessionId: _j, blocker: _k, assignmentBinding: _l, ...aStructure } = a;
          const { status: _m, reporterSessionId: _n, blocker: _o, assignmentBinding: _p, ...bStructure } = b;
          requireProgress(canonical(aStructure) === canonical(bStructure), "conflict");
          if (r.assign.includes(a.id))
            requireProgress(taskFacts(a, previous) === taskFacts(b, next), "conflict");
        }
      }
    }
    previous = next;
  }
  requireProgress(canonical(previous) === canonical(current), "conflict");
  return revision;
}

// shared/store-mutations.ts
import path5 from "node:path";

// shared/openspec.ts
var OPENSPEC_LIMITS = {
  replyBytes: 512 * 1024,
  activeChangesPerPage: 8,
  archivedChangesPerPage: 50,
  filesPerChange: 200,
  tasksPerChange: 1000,
  walkEntries: 2000,
  walkDepth: 8,
  documentBytes: LIMITS.documentBytes,
  directoryChars: 4096,
  relativePathChars: 1024,
  entryNameChars: 255,
  commandDeadlineMs: 1e4,
  requestDeadlineMs: 15000,
  commandOutputBytes: 4 * 1024 * 1024,
  concurrentCommands: 2,
  workedOnEntries: 50,
  manifestBytes: 64 * 1024,
  scriptHeadBytes: 256,
  executableHeadBytes: 64,
  manifestSearchFolders: 3
};
if (OPENSPEC_LIMITS.replyBytes >= LIMITS.responseBytes)
  throw new Error("OpenSpec reply budget must stay below the service reply limit");
var TRUNCATION_MARK = "…";
var TEXT_CAPS = {
  label: 80,
  artifactId: 128,
  heading: 256,
  taskText: 1024,
  filePath: OPENSPEC_LIMITS.relativePathChars,
  documentPage: 32 * 1024,
  schemaName: 128
};
function capText(value, cap) {
  if (!Number.isSafeInteger(cap) || cap < 1)
    throw new RangeError("cap");
  if (value.length <= cap)
    return { text: value, truncated: false };
  let end = cap - TRUNCATION_MARK.length;
  if (end > 0 && /[\ud800-\udbff]/.test(value[end - 1]))
    end -= 1;
  return { text: value.slice(0, Math.max(0, end)) + TRUNCATION_MARK, truncated: true };
}
var encoder2 = new TextEncoder;
var ROUTE_REASONS = [
  "command-not-found",
  "command-disabled",
  "form-not-supported",
  "version-not-tested",
  "version-not-plain",
  "version-mismatch",
  "version-check-failed",
  "link-not-created",
  "runtime-folder-unusable",
  "runtime-folder-in-root"
];
var VERSION_CHECK_FAILURES = ["command-failed", "command-timed-out", "output-too-large", "reply-unusable"];
var INCOMPLETE_REASONS = [
  ...VERSION_CHECK_FAILURES,
  "request-timed-out",
  "file-unreadable",
  "file-oversized",
  "file-not-text",
  "file-linked",
  "path-refused",
  "schema-unresolved",
  "schema-not-default",
  "bound-reached",
  "budget-reached"
];
var STATE_REASONS = [
  "no-openspec-folder",
  "openspec-folder-unusable",
  "store-not-registered",
  "stores-need-command",
  "archived-from-files",
  "recorded-path-ambiguous",
  "moved-with-archive",
  "source-unverified",
  "store-unavailable"
];
var REASON_CODES = [...ROUTE_REASONS, ...INCOMPLETE_REASONS, ...STATE_REASONS, "conflict"];
var FACT_ONLY_REASONS = new Set(["archived-from-files", "moved-with-archive", "stores-need-command", "recorded-path-ambiguous", "source-unverified"]);
var FORBIDDEN_WIRE_KEYS = ["canonicalPath", "realPath", "resolvedPath", "absolutePath", "confinementBase", "rootPath", "runFolder", "linkPath", "linkSpellings"];
var FORBIDDEN_REPLY_KEYS = [...FORBIDDEN_WIRE_KEYS, "directory"];
var RUNTIME_FOLDER = {
  name: "agent-progress-runtime",
  runsName: "runs",
  linkName: "openspec",
  namePattern: /^[0-9a-f]{32}$/,
  nameBytes: 16,
  clearMarginMs: 60000
};
var RUN_FOLDER_CLEAR_AFTER_MS = OPENSPEC_LIMITS.requestDeadlineMs + RUNTIME_FOLDER.clearMarginMs;

// shared/task-discovery.ts
var tasks2 = "SELECT json_extract(value,'$.id') FROM json_each(NEW.snapshot,'$.items') WHERE json_extract(value,'$.kind')='task'";
var schema = {
  task_discovery_origins: `CREATE TABLE task_discovery_origins (source TEXT NOT NULL, plan TEXT NOT NULL, task TEXT NOT NULL, origin TEXT NOT NULL,
    PRIMARY KEY(source,plan,task), CHECK(task<>origin)) WITHOUT ROWID`,
  task_discovery_revise: `CREATE TRIGGER task_discovery_revise AFTER UPDATE OF snapshot ON plans
    WHEN json_extract(OLD.snapshot,'$.structuralRevision') <> json_extract(NEW.snapshot,'$.structuralRevision')
    BEGIN DELETE FROM task_discovery_origins WHERE source=OLD.source AND plan=OLD.id AND (task NOT IN (${tasks2}) OR origin NOT IN (${tasks2})); END`,
  task_discovery_delete: `CREATE TRIGGER task_discovery_delete AFTER DELETE ON plans
    BEGIN DELETE FROM task_discovery_origins WHERE source=OLD.source AND plan=OLD.id; END`
};
function installed(db) {
  const rows = db.prepare("SELECT name,sql FROM sqlite_master WHERE name GLOB 'task_discovery_*'").all();
  if (!rows.length)
    return false;
  requireProgress(rows.length === Object.keys(schema).length && rows.every((r) => typeof r.name === "string" && Object.hasOwn(schema, r.name) && r.sql === schema[r.name]), "schema");
  return true;
}
function editDiscovery(db, plan, task, origin, remove) {
  requireProgress(task !== origin && [task, origin].every((id) => plan.items.some((item) => item.kind === "task" && item.id === id)));
  const exists = installed(db);
  if (remove) {
    requireProgress(exists && db.prepare("DELETE FROM task_discovery_origins WHERE source=? AND plan=? AND task=? AND origin=?").run(plan.sourceId, plan.id, task, origin).changes === 1, "not-found");
    return;
  }
  if (!exists)
    for (const sql of Object.values(schema))
      db.exec(sql);
  db.prepare(`INSERT INTO task_discovery_origins (source,plan,task,origin) VALUES(?,?,?,?)
    ON CONFLICT(source,plan,task) DO UPDATE SET origin=excluded.origin`).run(plan.sourceId, plan.id, task, origin);
}
function discoveryOrigins(db, source, plan, ids) {
  const origins = new Map;
  if (!ids.length || !installed(db))
    return origins;
  const rows = db.prepare("SELECT task,origin FROM task_discovery_origins WHERE source=? AND plan=? AND task IN (SELECT value FROM json_each(?))").all(source, plan, JSON.stringify(ids));
  for (const row of rows)
    origins.set(String(row.task), String(row.origin));
  return origins;
}

// shared/plan-relation-store.ts
import { createHash as createHash6 } from "node:crypto";

// shared/dependency-derivation.ts
var prerequisiteKey = (fact) => fact.kind !== "not-task" && fact.plan ? `${fact.plan}/${fact.id}` : fact.id;
function singleUnmet(status, facts) {
  if (status !== "pending")
    return;
  let only;
  for (const fact of facts) {
    if (fact.kind !== "task")
      return;
    if (fact.status === "done")
      continue;
    if (only && prerequisiteKey(only) !== prerequisiteKey(fact))
      return;
    only = fact;
  }
  return only;
}
function externalPrerequisite(r) {
  const key = { id: r.target.item, plan: r.target.plan };
  return r.observed ? { ...key, kind: "task", status: r.observed.status } : { ...key, kind: "unresolved" };
}

// shared/plan-relation-store.ts
var table = "plan_relation_edges";
var retainedTasks = `SELECT json_extract(value,'$.id') FROM json_each(NEW.snapshot,'$.items')
  WHERE json_extract(value,'$.kind')='task' AND json_type(value,'$.id')='text'`;
var definitions4 = {
  [table]: `CREATE TABLE ${table} (
    source TEXT NOT NULL, plan TEXT NOT NULL, item TEXT NOT NULL, kind TEXT NOT NULL,
    target_plan TEXT NOT NULL, target_item TEXT NOT NULL, live INTEGER NOT NULL CHECK(live IN (0,1)),
    CHECK(plan<>target_plan), PRIMARY KEY(source,plan,kind,item,target_plan,target_item)
  ) WITHOUT ROWID`,
  plan_relation_incoming: `CREATE INDEX plan_relation_incoming ON ${table}(source,target_plan,kind,plan,item,target_item) WHERE live=1`,
  plan_relation_membership: `CREATE TRIGGER plan_relation_membership AFTER UPDATE OF snapshot ON plans
    WHEN json_extract(OLD.snapshot,'$.structuralRevision') <> json_extract(NEW.snapshot,'$.structuralRevision')
    BEGIN
      DELETE FROM ${table} WHERE source=OLD.source AND plan=OLD.id AND item NOT IN (${retainedTasks});
      UPDATE ${table} SET live=0 WHERE source=OLD.source AND target_plan=OLD.id AND live=1 AND target_item<>'' AND target_item NOT IN (${retainedTasks});
    END`,
  plan_relation_deleted: `CREATE TRIGGER plan_relation_deleted AFTER DELETE ON plans BEGIN
    DELETE FROM ${table} WHERE source=OLD.source AND plan=OLD.id;
    UPDATE ${table} SET live=0 WHERE source=OLD.source AND target_plan=OLD.id AND live=1;
  END`
};
var normalize3 = (sql) => sql.trim().replace(/\s+/g, " ");
function installed2(db) {
  const rows = db.prepare("SELECT name,sql FROM sqlite_master WHERE name GLOB 'plan_relation_*'").all();
  if (!rows.length)
    return false;
  const schema = definitions4;
  requireProgress(rows.length === Object.keys(schema).length && rows.every((r) => typeof r.name === "string" && Object.hasOwn(schema, r.name) && normalize3(String(r.sql)) === normalize3(schema[r.name])), "schema");
  return true;
}
var unknown2 = Symbol("unknown relation snapshot");
var columns = "plan,item,target_plan,target_item,live";
var target = (r) => ({ plan: r.target_plan, item: r.target_item });
var dependent = (r) => ({ plan: r.plan, item: r.item });
var keyOf = (e) => `${e.plan}/${e.item}`;

class RelationGraph {
  snapshots = new Map;
  outgoing = new Map;
  checked = new Set;
  cleanup;
  db;
  source;
  bytes = RELATION_LIMITS.snapshotBytes;
  visits = 0;
  limited = false;
  constructor(db, source) {
    this.db = db;
    this.source = source;
    this.cleanup = cleanupInstalled(db);
  }
  snapshot(plan) {
    if (this.snapshots.has(plan))
      return this.snapshots.get(plan);
    if (this.snapshots.size >= RELATION_LIMITS.plans) {
      this.limited = true;
      return unknown2;
    }
    const raw = this.db.prepare(`SELECT revision,CASE WHEN length(CAST(snapshot AS BLOB))<=? THEN snapshot END AS snapshot
      FROM plans WHERE source=? AND id=?`).get(this.bytes, this.source, plan);
    const state = this.cleanup ? cleanupState(this.db, this.source, plan) : undefined;
    let snapshot = null;
    if (raw && state?.state !== "deleted") {
      snapshot = unknown2;
      if (typeof raw.snapshot === "string") {
        this.bytes -= Buffer.byteLength(raw.snapshot);
        try {
          const p = JSON.parse(raw.snapshot);
          if (p?.sourceId === this.source && p.id === plan && p.revision === raw.revision && Number.isSafeInteger(p.revision) && p.revision > 0 && ["active", "finished", "cancelled", "failed"].includes(p.lifecycle)) {
            snapshot = {
              revision: p.revision,
              cleanupRev: Number(state?.generation ?? 0),
              visible: state?.state !== "archived",
              active: p.lifecycle === "active",
              owner: p.sessionId,
              items: new Map(graphItems(p.items).map((i) => [i.id, i]))
            };
          }
        } catch (error) {
          if (!(error instanceof SyntaxError) && !(error instanceof ProgressError && error.code === "corrupt"))
            throw error;
        }
      }
      if (snapshot === unknown2)
        this.limited = true;
    }
    this.snapshots.set(plan, snapshot);
    return snapshot;
  }
  edges(e) {
    let cached = this.outgoing.get(e.plan);
    if (!cached) {
      cached = new Map;
      const rows = this.db.prepare(`SELECT ${columns} FROM ${table} WHERE source=? AND plan=? AND kind='requires'
        ORDER BY item,target_plan,target_item LIMIT ?`).all(this.source, e.plan, RELATION_LIMITS.edges + 1);
      if (rows.length > RELATION_LIMITS.edges)
        this.limited = true;
      for (const row of rows) {
        const edges = cached.get(row.item) ?? [];
        edges.push(row);
        cached.set(row.item, edges);
      }
      this.outgoing.set(e.plan, cached);
    }
    return cached.get(e.item) ?? [];
  }
  observe(e) {
    const p = this.snapshot(e.plan);
    if (!p || p === unknown2 || !p.visible)
      return null;
    const i = p.items.get(e.item);
    return i?.kind === "task" ? { revision: p.revision, cleanupRev: p.cleanupRev, status: i.status } : null;
  }
  acyclic(start) {
    const visiting = new Set;
    const stack = [{ e: start, exit: false }];
    while (stack.length) {
      if (++this.visits > RELATION_LIMITS.visits || this.limited) {
        this.limited = true;
        return false;
      }
      const { e, exit } = stack.pop();
      const key = keyOf(e);
      if (exit) {
        visiting.delete(key);
        this.checked.add(key);
        continue;
      }
      if (this.checked.has(key))
        continue;
      if (visiting.has(key))
        return false;
      const p = this.snapshot(e.plan);
      if (!p || p === unknown2 || p.items.get(e.item)?.kind !== "task") {
        this.limited = true;
        return false;
      }
      visiting.add(key);
      stack.push({ e, exit: true });
      for (const id of p.items.get(e.item).dependencies)
        stack.push({ e: { plan: e.plan, item: id }, exit: false });
      for (const edge of this.edges(e))
        if (edge.live)
          stack.push({ e: target(edge), exit: false });
    }
    return true;
  }
  unlocks(edge) {
    const p = this.snapshot(edge.plan);
    if (!p || p === unknown2 || !p.visible || !p.active)
      return false;
    const i = p.items.get(edge.item);
    if (i?.kind !== "task" || i.status !== "pending")
      return false;
    const facts = i.dependencies.map((id) => {
      const task = p.items.get(id);
      return { kind: "task", id, status: task.status };
    });
    for (const r of this.edges(dependent(edge)))
      facts.push(externalPrerequisite({ item: r.item, target: target(r), observed: r.live ? this.observe(target(r)) : null }));
    const only = singleUnmet(i.status, facts);
    return only?.kind === "task" && only.id === edge.target_item && only.plan === edge.target_plan;
  }
}
function editPlanRelation(db, local, r, child) {
  const link = r.relation;
  if (link.kind === "discovered-from")
    return editDiscovery(db, local, r.item, link.item, r.action === "remove");
  requireProgress(local.items.some((i) => i.id === r.item && i.kind === "task"));
  const values = [local.sourceId, local.id, link.kind, r.item, link.plan, link.kind === "requires" ? link.item : ""];
  const hasStorage = installed2(db);
  if (r.action === "remove") {
    requireProgress(hasStorage && db.prepare(`DELETE FROM ${table} WHERE source=? AND plan=? AND kind=? AND item=? AND target_plan=? AND target_item=?`).run(...values).changes === 1, "not-found");
    return;
  }
  if (!hasStorage)
    for (const sql of Object.values(definitions4))
      db.exec(sql);
  const graph = new RelationGraph(db, local.sourceId);
  const p = graph.snapshot(link.plan);
  requireProgress(p !== unknown2 && (!p || p.visible), "conflict");
  let live;
  if (link.kind === "child-plan") {
    requireProgress(p && p.revision === link.targetRev, "conflict");
    requireProgress(identifier2(p.owner) && (p.owner === local.sessionId || child?.sessionId === p.owner && child.sourceId === local.sourceId && child.verifiedSource && child.ancestry?.includes(local.sessionId)), "assignment");
    const occupied = db.prepare(`SELECT 1 FROM ${table} WHERE source=? AND plan=? AND kind='child-plan' AND item=? AND target_plan<>? LIMIT 1`);
    const incoming = db.prepare(`SELECT 1 FROM ${table} WHERE source=? AND target_plan=? AND kind='child-plan' AND live=1 LIMIT 1`);
    const outgoing = db.prepare(`SELECT 1 FROM ${table} WHERE source=? AND plan=? AND kind='child-plan' AND live=1 LIMIT 1`);
    requireProgress(!occupied.get(local.sourceId, local.id, r.item, link.plan) && !incoming.get(local.sourceId, local.id) && !outgoing.get(local.sourceId, link.plan), "invalid");
    live = true;
  } else {
    live = p?.items.get(link.item)?.kind === "task";
    requireProgress(link.targetRev === (live ? p.revision : 0), "conflict");
  }
  db.prepare(`INSERT INTO ${table}(source,plan,kind,item,target_plan,target_item,live) VALUES(?,?,?,?,?,?,?)
    ON CONFLICT(source,plan,kind,item,target_plan,target_item) DO UPDATE SET live=excluded.live`).run(...values, Number(live));
  const count = db.prepare(`SELECT count(*) AS n FROM (SELECT 1 FROM ${table} WHERE source=? AND plan=? AND kind=? LIMIT ?)`).get(local.sourceId, local.id, link.kind, RELATION_LIMITS.edges + 1);
  requireProgress(Number(count?.n) <= RELATION_LIMITS.edges, "invalid");
  if (live && link.kind === "requires")
    requireProgress(graph.acyclic({ plan: local.id, item: r.item }), "invalid");
}
function childObserver(db, source) {
  const graph = new RelationGraph(db, source);
  const facts = new Map;
  return (plan, live) => {
    if (!live)
      return null;
    if (!facts.has(plan)) {
      const p = graph.snapshot(plan);
      if (p && p !== unknown2 && p.visible) {
        const items = [...p.items.values()];
        const { done, total } = countItems(items);
        facts.set(plan, {
          revision: p.revision,
          cleanupRev: p.cleanupRev,
          done,
          total,
          blocked: p.active && items.some((i) => i.kind === "task" && i.status === "blocked")
        });
      } else
        facts.set(plan, null);
    }
    return facts.get(plan) ?? null;
  };
}
function readChildTasks(db, source, plan) {
  const outgoing = db.prepare(`SELECT ${columns} FROM ${table} WHERE source=? AND plan=? AND kind='child-plan'
    ORDER BY item,target_plan LIMIT ?`);
  const edges = outgoing.all(source, plan, RELATION_LIMITS.edges + 1);
  if (!edges.length)
    return;
  const observe = childObserver(db, source);
  const rows = edges.slice(0, RELATION_LIMITS.edges).map((e) => ({ plan: e.target_plan, item: e.item, observed: observe(e.target_plan, e.live === 1) }));
  return { coverage: edges.length <= RELATION_LIMITS.edges && rows.every((r) => r.observed !== null) ? "complete" : "partial", rows };
}
function childPlanRollups(db, source) {
  if (!installed2(db))
    return () => {
      return;
    };
  const observe = childObserver(db, source);
  const targets = db.prepare(`SELECT target_plan, max(live) AS live FROM ${table} WHERE source=? AND plan=? AND kind='child-plan'
    GROUP BY target_plan ORDER BY target_plan LIMIT ?`);
  return (plan) => {
    const rows = targets.all(source, plan, RELATION_LIMITS.plans + 1);
    if (!rows.length)
      return;
    const plans = rows.slice(0, RELATION_LIMITS.plans).map((r) => ({ plan: r.target_plan, observed: observe(r.target_plan, r.live === 1) }));
    return { coverage: rows.length <= RELATION_LIMITS.plans && plans.every((r) => r.observed !== null) ? "complete" : "partial", plans };
  };
}
function projectPlanRelations(db, pin) {
  const { source, plan } = pin;
  const requires = [], requiredBy = [];
  let coverage = "complete";
  let children;
  if (installed2(db)) {
    children = readChildTasks(db, source, plan);
    const read = (column, live) => db.prepare(`SELECT ${columns} FROM ${table}
      WHERE source=? AND ${column}=? AND kind='requires' ${live} ORDER BY plan,item,target_plan,target_item LIMIT ?`).all(source, plan, RELATION_LIMITS.edges + 1);
    const outgoing = read("plan", ""), incoming = read("target_plan", "AND live=1");
    const graph = new RelationGraph(db, source);
    let valid = outgoing.length <= RELATION_LIMITS.edges && incoming.length <= RELATION_LIMITS.edges;
    for (const r of outgoing.slice(0, RELATION_LIMITS.edges)) {
      const observed = r.live ? graph.observe(target(r)) : null;
      const sound = !r.live || graph.acyclic(dependent(r));
      valid &&= sound;
      requires.push({ item: r.item, target: target(r), observed: sound ? observed : null });
    }
    for (const r of incoming.slice(0, RELATION_LIMITS.edges)) {
      const observed = graph.observe(dependent(r));
      const sound = graph.acyclic(dependent(r));
      valid &&= sound;
      requiredBy.push({
        item: r.target_item,
        dependent: dependent(r),
        observed: sound ? observed : null,
        unlocks: sound && observed !== null && graph.observe(target(r)) !== null && graph.unlocks(r)
      });
    }
    if (!valid || graph.limited) {
      coverage = "partial";
      for (const r of requiredBy)
        r.unlocks = false;
    }
  }
  const facts = { version: PLAN_RELATIONS, ...pin, coverage, requires, requiredBy, ...children ? { children } : {} };
  return { ...facts, token: createHash6("sha256").update(JSON.stringify(facts)).digest("hex") };
}

// shared/staged-uploads.ts
var UPLOAD_EXPIRY_MS = 30 * 24 * 60 * 60 * 1000;
var UPLOAD_SWEEP = { chunks: 32, dated: 4, staged: 1024, following: 256 };
function pruneUploads(db, source, plan, revision, now = Date.now(), position = Math.random()) {
  db.prepare("DELETE FROM chunks WHERE source=? AND plan=? AND expected<?").run(source, plan, revision);
  const range = db.prepare("SELECT (SELECT min(rowid) FROM chunks) AS low,(SELECT max(rowid) FROM chunks) AS high").get();
  if (range.low === null)
    return;
  const start = Number(range.low) + Math.floor(position * (Number(range.high) - Number(range.low) + 1));
  const read = (bound, limit) => db.prepare(`SELECT rowid AS id,source,plan,owner,upload,expected FROM chunks WHERE rowid${bound}? ORDER BY rowid LIMIT ?`).all(start, limit);
  const window = read(">=", UPLOAD_SWEEP.chunks);
  window.push(...read("<", UPLOAD_SWEEP.chunks - window.length));
  const current = db.prepare("SELECT revision FROM plans WHERE source=? AND id=?");
  const orphans = new Map;
  for (const row of window) {
    const key = [String(row.source), String(row.plan), String(row.owner), String(row.upload)];
    const owner = current.get(key[0], key[1]);
    if (!owner) {
      if (orphans.size < UPLOAD_SWEEP.dated)
        orphans.set(JSON.stringify(key), key);
    } else if (Number(owner.revision) > Number(row.expected))
      db.prepare("DELETE FROM chunks WHERE rowid=?").run(row.id);
  }
  for (const key of orphans.values())
    if (lastStagedBefore(db, key[0], key[1], now - UPLOAD_EXPIRY_MS))
      db.prepare("DELETE FROM chunks WHERE source=? AND plan=? AND owner=? AND upload=?").run(...key);
}
function lastStagedBefore(db, source, plan, cutoff) {
  const staged = db.prepare("SELECT max(id) AS id,count(*) AS n FROM (SELECT rowid AS id FROM receipts WHERE source=? AND plan=? LIMIT ?)").get(source, plan, UPLOAD_SWEEP.staged + 1);
  if (staged.id === null || Number(staged.n) > UPLOAD_SWEEP.staged)
    return false;
  const next = db.prepare(`SELECT json_extract(c.payload,'$.reportedAt') AS at
    FROM (SELECT rowid AS id,source,plan,receipt FROM receipts WHERE rowid>? ORDER BY rowid LIMIT ?) r CROSS JOIN contributions c
    WHERE json_type(r.receipt,'$.staged') IS NULL AND json_type(r.receipt,'$.structuralRev')='integer'
      AND c.source=r.source AND c.plan=r.plan AND c.revision=json_extract(r.receipt,'$.rev')
    ORDER BY r.id LIMIT 1`).get(staged.id, UPLOAD_SWEEP.following);
  return Date.parse(String(next?.at)) < cutoff;
}

// shared/user-cancel.ts
var PLAN_USER_CANCEL_MAX_BYTES = 16384;
var USER_CANCEL_ACTOR = { kind: "user", action: "cancel" };
var record3 = (v) => !!v && typeof v === "object" && !Array.isArray(v);
var integer4 = (v, min) => typeof v === "number" && Number.isSafeInteger(v) && v >= min;
function parseUserCancel(v) {
  requireProgress(record3(v) && Object.keys(v).length === 8);
  const { storeId, binding, source, plan, rev, cleanupRev, oid, confirmed } = v;
  requireProgress(identifier2(storeId) && identifier2(source) && identifier2(plan) && identifier2(oid));
  requireProgress(integer4(rev, 1) && integer4(cleanupRev, 0) && confirmed === true);
  requireProgress(record3(binding) && Object.keys(binding).length === 2);
  const { sourceId, verified } = binding;
  requireProgress((sourceId === null || identifier2(sourceId)) && typeof verified === "boolean");
  return { storeId, binding: { sourceId, verified }, source, plan, rev, cleanupRev, oid, confirmed };
}

// shared/store-plans.ts
var userCancelActor = JSON.stringify(USER_CANCEL_ACTOR);
function matchesReadBinding(readBinding, binding) {
  return binding.sourceId === readBinding.sourceId && binding.verified === readBinding.verified;
}
function raw(db, source, id) {
  const row = db.prepare("SELECT snapshot FROM plans WHERE source=? AND id=?").get(source, id);
  try {
    if (!row)
      return;
    const p = JSON.parse(String(row.snapshot));
    requireProgress(p.sourceId === source && p.id === id && Array.isArray(p.items) && Array.isArray(p.links), "corrupt");
    for (const item of p.items)
      if (!currentBinding(item.assignmentBinding, p, item.id))
        delete item.assignmentBinding;
    return p;
  } catch {
    throw new ProgressError("corrupt");
  }
}
function mainSessionKind(db, source, session) {
  const row = db.prepare("SELECT CASE WHEN length(CAST(actor AS BLOB))<=16384 THEN actor END AS actor FROM sessions WHERE source=? AND id=?").get(source, session);
  try {
    const a = JSON.parse(String(row?.actor));
    if (!a || a.sourceId !== source || a.sessionId !== session)
      return "unknown";
    if (a.parentId === null)
      return "top-level";
    return identifier2(a.parentId) ? "subagent" : "unknown";
  } catch {
    return "unknown";
  }
}
function summary(db, p) {
  const { items, links: _links, boundCanonicalPath: _bound, turnObservation: _turn, childPlans: _children, ...rest } = p;
  const state = cleanupInstalled(db) ? cleanupState(db, p.sourceId, p.id) : undefined;
  return { ...rest, mainSessionKind: mainSessionKind(db, p.sourceId, p.sessionId), ...state ? { cleanup: { state: state.state, revision: Number(state.generation) } } : {}, counts: countItems(items), working: items.filter((i) => i.kind === "task" && i.status === "working").map((i) => i.id) };
}
function metadata(db, readBinding) {
  const meta = db.prepare("SELECT * FROM meta WHERE singleton=1").get();
  const sources = db.prepare("SELECT * FROM sources ORDER BY id").all().map((r) => ({ id: String(r.id), configRoot: String(r.config_root), dataRoot: String(r.data_root), verified: Boolean(r.verified) }));
  return { protocolVersion: VERSION, schemaVersion: VERSION, storeId: String(meta.store_id), sources, sourceBinding: { ...readBinding }, captureEnabled: Boolean(meta.enabled), coverage: "recorded-only", diagnostics: [...!meta.enabled ? ["capture-disabled"] : [], ...sources.some((s) => !s.verified) ? ["source-unverified"] : [], ...!readBinding.verified ? ["host-source-binding-unverified"] : []] };
}

// shared/store-transaction.ts
function storageError(e) {
  if (e instanceof ProgressError)
    return e;
  const err = e;
  if ([5, 6].includes(err?.errcode ?? 0) || /locked|busy/i.test(err?.message ?? ""))
    return new ProgressError("busy");
  if ([11, 26].includes(err?.errcode ?? 0) || /malformed|not a database/i.test(err?.message ?? ""))
    return new ProgressError("corrupt");
  return new ProgressError("storage");
}
function transaction(db, write, action) {
  try {
    db.exec(write ? "BEGIN IMMEDIATE" : "BEGIN");
  } catch (e) {
    throw storageError(e);
  }
  try {
    requireProgress(Number(db.prepare("PRAGMA user_version").get().user_version) === VERSION, "schema");
    const value = action();
    db.exec("COMMIT");
    return value;
  } catch (e) {
    try {
      db.exec("ROLLBACK");
    } catch {}
    throw storageError(e);
  }
}

// shared/store-mutations.ts
function delegationControl(db) {
  const row = db.prepare("SELECT enabled,generation FROM meta JOIN delegation_control USING(singleton)").get();
  return { enabled: row.enabled === 1, generation: Number(row.generation) };
}
function validateDeclaration(db, readBinding, value, actor) {
  const r = parseRequest(value);
  requireProgress(r.op === "delegate");
  return transaction(db, false, () => validateDeclarationMutation(db, readBinding, r, actor));
}
function validateDeclarationMutation(db, readBinding, r, actor) {
  requireProgress(delegationControl(db).enabled, "disabled");
  const source = db.prepare("SELECT verified FROM sources WHERE id=?").get(actor.sourceId);
  requireProgress(actor.verifiedSource && source?.verified === 1 && readBinding.verified && readBinding.sourceId === actor.sourceId, "source-unverified");
  const state = cleanupInstalled(db) ? cleanupState(db, actor.sourceId, r.plan) : undefined;
  requireProgress(state?.state !== "deleted", "not-found");
  requireProgress(state?.state !== "archived", "closed");
  const p = raw(db, actor.sourceId, r.plan);
  requireProgress(p, "not-found");
  requireProgress(p.sessionId === actor.sessionId, "assignment");
  requireProgress(p.lifecycle === "active", "closed");
  requireProgress(p.revision === r.rev, "conflict", p.revision);
  assignmentIDs(p, r.assign);
  requireProgress(p.links.every((l) => l.itemIds.every((id) => !r.assign.includes(id))), "assignment");
  return delegationControl(db).generation;
}
function cancelPlan(db, readBinding, value) {
  const r = parseUserCancel(value);
  const hash = digest(canonical(["plan-user-cancel-v1", r]));
  return transaction(db, true, () => {
    const meta = db.prepare("SELECT store_id,enabled FROM meta WHERE singleton=1").get();
    requireProgress(meta, "corrupt");
    const sourceBinding = { ...readBinding };
    requireProgress(meta.store_id === r.storeId && sourceBinding.sourceId === r.binding.sourceId && sourceBinding.verified === r.binding.verified, "binding");
    requireProgress(sourceBinding.verified && r.source === sourceBinding.sourceId && db.prepare("SELECT verified FROM sources WHERE id=?").get(r.source)?.verified === 1, "source-unverified");
    requireProgress(meta.enabled === 1, "disabled");
    const cleanup = cleanupInstalled(db) ? cleanupState(db, r.source, r.plan) : undefined;
    requireProgress(cleanup?.state !== "deleted", "not-found");
    requireProgress(cleanup?.state !== "archived", "closed");
    const p = raw(db, r.source, r.plan);
    requireProgress(p, "not-found");
    const replay = db.prepare("SELECT payload_hash,CASE WHEN length(CAST(receipt AS BLOB))<=? THEN receipt END AS receipt FROM receipts WHERE source=? AND plan=? AND oid=?").get(PLAN_USER_CANCEL_MAX_BYTES, r.source, r.plan, r.oid);
    const receiptFor = (rev, structuralRev, reportedAt) => ({
      storeId: r.storeId,
      sourceBinding,
      source: r.source,
      plan: r.plan,
      oid: r.oid,
      rev,
      structuralRev,
      lifecycle: "cancelled",
      actor: "user",
      reportedAt
    });
    if (replay) {
      requireProgress(replay.payload_hash === hash, "operation-reused");
      requireProgress(typeof replay.receipt === "string", "corrupt");
      let saved;
      try {
        saved = JSON.parse(replay.receipt);
      } catch {
        throw new ProgressError("corrupt");
      }
      requireProgress(saved && saved.rev === r.rev + 1 && Number.isSafeInteger(saved.rev) && typeof saved.structuralRev === "number" && Number.isSafeInteger(saved.structuralRev) && saved.structuralRev >= 1 && saved.structuralRev <= r.rev && typeof saved.reportedAt === "string" && Number.isFinite(Date.parse(saved.reportedAt)) && new Date(saved.reportedAt).toISOString() === saved.reportedAt, "corrupt");
      const receipt = receiptFor(saved.rev, saved.structuralRev, saved.reportedAt);
      requireProgress(canonical(saved) === canonical(receipt), "corrupt");
      return receipt;
    }
    requireProgress((cleanup?.generation ?? 0) === r.cleanupRev && p.revision === r.rev, "conflict", p.revision);
    requireProgress(["active", "finished", "failed", "cancelled"].includes(p.lifecycle), "corrupt");
    requireProgress(p.lifecycle === "active", "closed");
    requireProgress(p.revision < Number.MAX_SAFE_INTEGER && Number.isSafeInteger(p.structuralRevision) && p.structuralRevision >= 1 && p.structuralRevision <= p.revision, "corrupt");
    p.revision++;
    p.lifecycle = "cancelled";
    p.reportedAt = new Date().toISOString();
    for (const item of p.items) {
      delete item.blocker;
      if (item.assignmentBinding)
        item.assignmentBinding.validAtRevision = p.revision;
    }
    const snapshot = JSON.stringify(p);
    const updated = db.prepare("UPDATE plans SET revision=?,snapshot=? WHERE source=? AND id=? AND revision=?").run(p.revision, snapshot, r.source, r.plan, r.rev);
    requireProgress(updated.changes === 1, "corrupt");
    db.prepare("INSERT INTO revisions VALUES(?,?,?,?,?)").run(r.source, r.plan, p.revision, snapshot, userCancelActor);
    const receipt = receiptFor(p.revision, p.structuralRevision, p.reportedAt);
    db.prepare("INSERT INTO receipts VALUES(?,?,?,?,?)").run(r.source, r.plan, r.oid, hash, JSON.stringify(receipt));
    return receipt;
  });
}
function applyMutation(db, readBinding, value, actor, capture, child, binding, card = false) {
  const r = parseRequest(value);
  requireProgress(r.op !== "read" && r.op !== "delegate");
  const hash = digest(canonical({ request: r, session: actor.sessionId, source: actor.sourceId, ...binding ? { binding } : {} }));
  const receiptStatement = db.prepare("INSERT INTO receipts VALUES(?,?,?,?,?)");
  return (() => {
    requireProgress(Boolean(db.prepare("SELECT enabled FROM meta WHERE singleton=1").get().enabled), "disabled");
    if (binding) {
      requireProgress(r.op === "link" && delegationControl(db).generation === binding.generation, "disabled");
      requireProgress(readBinding.verified && readBinding.sourceId === actor.sourceId, "source-unverified");
      requireProgress(child?.parentId === actor.sessionId && child.ancestry !== null && child.directory === actor.directory && child.projectId === actor.projectId, "assignment");
    }
    const cleanup = cleanupInstalled(db) ? cleanupState(db, actor.sourceId, r.plan) : undefined;
    requireProgress(cleanup?.state !== "deleted", "not-found");
    requireProgress(cleanup?.state !== "archived", "closed");
    const source = db.prepare("SELECT verified FROM sources WHERE id=?").get(actor.sourceId);
    requireProgress(source, "binding");
    if (r.op === "relate")
      requireProgress(actor.verifiedSource && source.verified === 1 && readBinding.verified && readBinding.sourceId === actor.sourceId, "source-unverified");
    const replay = db.prepare("SELECT * FROM receipts WHERE source=? AND plan=? AND oid=?").get(actor.sourceId, r.plan, r.oid);
    if (replay) {
      requireProgress(replay.payload_hash === hash, "operation-reused");
      return JSON.parse(String(replay.receipt));
    }
    const previous = raw(db, actor.sourceId, r.plan);
    const revision = previous?.revision ?? 0;
    requireProgress(r.rev === revision, "conflict", revision);
    const coordinator = !previous || previous.sessionId === actor.sessionId;
    if (!coordinator)
      requireProgress(r.op === "change", "assignment");
    if (previous?.lifecycle !== undefined && previous.lifecycle !== "active")
      requireProgress(coordinator && ["revise", "commit", "stage"].includes(r.op) && r.reopen, "closed");
    const now = new Date().toISOString();
    if (r.op === "stage") {
      requireProgress(coordinator, "assignment");
      const old = db.prepare("SELECT payload,expected FROM chunks WHERE source=? AND plan=? AND owner=? AND upload=? AND chunk=?").get(actor.sourceId, r.plan, actor.sessionId, r.upload, r.chunk);
      if (old)
        requireProgress(String(old.payload) === canonical(r.items) && Number(old.expected) === revision, "operation-reused");
      else
        db.prepare("INSERT INTO chunks VALUES(?,?,?,?,?,?,?)").run(actor.sourceId, r.plan, actor.sessionId, r.upload, r.chunk, revision, canonical(r.items));
      return saveReceipt({ plan: r.plan, rev: revision, structuralRev: previous?.structuralRevision ?? 0, staged: r.chunk });
    }
    let items = r.items;
    if (r.op === "commit") {
      const chunks = db.prepare("SELECT chunk,payload,expected FROM chunks WHERE source=? AND plan=? AND owner=? AND upload=? ORDER BY chunk").all(actor.sourceId, r.plan, actor.sessionId, r.upload);
      requireProgress(chunks.length === r.chunks && chunks.every((c, i) => c.chunk === i && c.expected === revision), "stage-incomplete");
      items = chunks.flatMap((c) => JSON.parse(String(c.payload)));
    }
    if (!previous)
      requireProgress(["start", "commit"].includes(r.op) && !!r.title && !!items, "not-found");
    else
      requireProgress(r.op !== "start", "invalid");
    const p = previous ? structuredClone(previous) : { id: r.plan, sourceId: actor.sourceId, title: r.title, sessionId: actor.sessionId, revision: 0, structuralRevision: 0, lifecycle: "active", reportedAt: now, directory: actor.directory, projectId: actor.projectId, items: [], links: [], document: { state: "unbound", checklistSynchronized: false, currentFile: "not-rechecked" } };
    for (const item of p.items)
      if (previous?.lifecycle !== "active" || item.kind !== "task" || item.status !== "blocked" || !validBlockerAnnotation(item.blocker, revision))
        delete item.blocker;
    requireProgress(p.revision < Number.MAX_SAFE_INTEGER);
    p.revision++;
    const annotate = (item, input) => {
      if (input !== undefined) {
        requireProgress(item.kind === "task" && (input === null || item.status === "blocked" && validBlockerInput(input)));
        if (input === null)
          delete item.blocker;
        else
          item.blocker = { ...input, reportedRevision: p.revision, reportedAt: now, reporterSessionId: actor.sessionId, attributedSessionId: r.attributed ?? actor.sessionId, mode: r.attributed ? "parent-relay" : "direct", validAtRevision: p.revision };
      }
      if (item.kind !== "task" || item.status !== "blocked")
        delete item.blocker;
    };
    if (coordinator) {
      p.directory = actor.directory;
      p.projectId = actor.projectId;
    }
    if (!binding)
      p.reportedAt = now;
    const structural = ["start", "revise", "commit"].includes(r.op);
    if (structural) {
      p.structuralRevision++;
      if (r.title)
        p.title = r.title;
      if (r.reopen)
        p.lifecycle = "active";
      if (items) {
        requireProgress(items.length <= LIMITS.planItems);
        const old = new Map(p.items.map((i) => [i.id, i]));
        p.items = items.map((i) => {
          const { blocker, ...fields } = i;
          const retained = old.get(i.id);
          const item = { ...fields, status: i.status ?? retained?.status ?? "pending", assigneeSessionId: i.kind === "task" ? retained?.assigneeSessionId : undefined, reporterSessionId: i.status !== undefined || !old.has(i.id) ? actor.sessionId : retained?.reporterSessionId };
          if (retained?.kind === "task" && retained.status === "blocked" && item.kind === "task" && item.status === "blocked" && retained.blocker)
            item.blocker = retained.blocker;
          if (retained?.kind === "task" && item.kind === "task" && retained.assignmentBinding)
            item.assignmentBinding = retained.assignmentBinding;
          annotate(item, blocker);
          return item;
        });
        requireProgress(validItemGraph(p.items));
        const ids = new Set(p.items.filter((i) => i.kind === "task").map((i) => i.id));
        p.links = p.links.map((l) => ({ ...l, itemIds: l.itemIds.filter((id) => ids.has(id)) })).filter((l) => l.itemIds.length > 0);
      }
    }
    let changed;
    if (r.op === "relate")
      editPlanRelation(db, previous, r, child);
    if (r.op === "change" || r.op === "finish" && r.changes) {
      const attributed = r.attributed ?? actor.sessionId;
      if (r.attributed)
        requireProgress(coordinator && r.attributed !== actor.sessionId, "assignment");
      if (!coordinator || r.attributed) {
        requireProgress(actor.verifiedSource && Boolean(source.verified), "source-unverified");
        const link = p.links.find((l) => l.sessionId === attributed);
        requireProgress(link && r.changes.every((c) => link.itemIds.includes(c.id)), "assignment");
        if (r.attributed)
          requireProgress(child?.sessionId === attributed && child.sourceId === actor.sourceId && child.verifiedSource && child.ancestry?.includes(p.sessionId), "assignment");
        else
          requireProgress(actor.ancestry?.includes(p.sessionId), "assignment");
      }
      requireProgress(new Set(r.changes.map((c) => c.id)).size === r.changes.length);
      for (const c of r.changes) {
        const item = p.items.find((i) => i.id === c.id);
        validRequest(item?.kind === "task", "change");
        item.status = c.status;
        item.reporterSessionId = actor.sessionId;
        annotate(item, c.blocker);
      }
      changed = r.changes.map((c) => c.id);
    }
    if (r.op === "link") {
      requireProgress(actor.verifiedSource && Boolean(source.verified), "source-unverified");
      requireProgress(child && child.sessionId === r.child && child.sourceId === actor.sourceId && child.verifiedSource && child.ancestry?.includes(actor.sessionId), "assignment");
      assignmentIDs(p, r.assign);
      const declared = [...r.assign];
      if (binding)
        r.assign = [...new Set([...p.links.find((l) => l.sessionId === r.child)?.itemIds ?? [], ...declared])];
      const other = p.links.filter((l) => l.sessionId !== r.child);
      requireProgress(other.every((l) => l.itemIds.every((id) => !r.assign.includes(id))), "assignment");
      p.links = [...other, ...r.assign.length ? [{ sessionId: r.child, itemIds: r.assign }] : []];
      requireProgress(p.links.length <= 64);
      for (const item of p.items) {
        if (item.assigneeSessionId === r.child)
          delete item.assigneeSessionId;
        if (r.assign.includes(item.id))
          item.assigneeSessionId = r.child;
      }
      for (const item of p.items) {
        if (!binding && (item.assignmentBinding?.childSessionId === r.child || r.assign.includes(item.id)))
          delete item.assignmentBinding;
        if (binding && declared.includes(item.id))
          item.assignmentBinding = { coordinatorSessionId: actor.sessionId, childSessionId: r.child, planId: p.id, itemId: item.id, tool: "subagent", messageId: binding.messageId, callId: binding.callId, observedAt: binding.observedAt, boundAt: now, boundRevision: p.revision, validAtRevision: p.revision };
      }
    }
    if (r.op === "finish") {
      if (r.outcome === "finished") {
        const counts = countItems(p.items);
        requireProgress(counts.total > 0 && counts.remaining === 0, "unfinished");
      }
      p.lifecycle = r.outcome;
    }
    if (r.op === "bind" || r.op === "start" && r.source) {
      requireProgress(capture && path5.isAbsolute(capture.path), "invalid");
      p.document = { ...p.document, path: capture.path, checklistSynchronized: false };
      p.boundCanonicalPath = capture.canonicalPath;
    }
    if (p.document.path && !binding && r.op !== "relate") {
      requireProgress(capture?.path === p.document.path, "binding");
      const oldHash = p.document.hash;
      p.document.state = capture.state;
      p.document.checkedAt = capture.checkedAt;
      if (capture.state === "captured") {
        requireProgress(capture.text !== undefined && capture.hash === digest(capture.text) && !!capture.canonicalPath && Buffer.byteLength(capture.text) <= LIMITS.documentBytes);
        const unchanged = oldHash === capture.hash && p.document.canonicalPath === capture.canonicalPath && p.document.captureId !== undefined;
        const captureId = unchanged ? p.document.captureId : Number(db.prepare("INSERT INTO captures(source,plan,revision,hash,text,captured_at,canonical_path) VALUES(?,?,?,?,?,?,?)").run(actor.sourceId, r.plan, p.revision, capture.hash, capture.text, capture.checkedAt, capture.canonicalPath).lastInsertRowid);
        p.document = {
          ...p.document,
          captureId,
          hash: capture.hash,
          capturedAt: unchanged ? p.document.capturedAt : capture.checkedAt,
          canonicalPath: capture.canonicalPath,
          checklistSynchronized: structural && !!items || r.op === "bind" && r.confirm === true || oldHash === capture.hash && p.document.checklistSynchronized
        };
        p.boundCanonicalPath ??= capture.canonicalPath;
      } else
        p.document.checklistSynchronized = false;
    }
    for (const item of p.items) {
      if (item.assignmentBinding) {
        item.assignmentBinding.validAtRevision = p.revision;
        if (!currentBinding(item.assignmentBinding, p, item.id))
          delete item.assignmentBinding;
      }
      if (p.lifecycle !== "active" || item.kind !== "task" || item.status !== "blocked")
        delete item.blocker;
      else if (item.blocker)
        item.blocker.validAtRevision = p.revision;
    }
    const snapshot = JSON.stringify(p);
    db.prepare("INSERT INTO plans VALUES(?,?,?,?) ON CONFLICT(source,id) DO UPDATE SET revision=excluded.revision,snapshot=excluded.snapshot").run(actor.sourceId, r.plan, p.revision, snapshot);
    db.prepare("INSERT INTO revisions VALUES(?,?,?,?,?)").run(actor.sourceId, r.plan, p.revision, snapshot, JSON.stringify(actor));
    db.prepare("INSERT INTO sessions VALUES(?,?,?) ON CONFLICT(source,id) DO UPDATE SET actor=excluded.actor").run(actor.sourceId, actor.sessionId, JSON.stringify(actor));
    if (child)
      db.prepare("INSERT INTO sessions VALUES(?,?,?) ON CONFLICT(source,id) DO UPDATE SET actor=excluded.actor").run(actor.sourceId, child.sessionId, JSON.stringify(child));
    const contribution = { revision: p.revision, reporterSessionId: actor.sessionId, reporterAgent: actor.agent, attributedSessionId: r.attributed ?? actor.sessionId, mode: r.attributed ? "parent-relay" : "direct", itemIds: changed ?? [], reportedAt: now };
    db.prepare("INSERT INTO contributions VALUES(?,?,?,?)").run(actor.sourceId, r.plan, p.revision, JSON.stringify(contribution));
    return saveReceipt({ plan: r.plan, rev: p.revision, structuralRev: p.structuralRevision, ...changed ? { changed } : {}, ...card ? cardFacts(p) : {} });
    function saveReceipt(receipt) {
      save(receipt);
      pruneUploads(db, actor.sourceId, r.plan, receipt.rev);
      return receipt;
    }
    function save(receipt) {
      receiptStatement.run(actor.sourceId, r.plan, r.oid, hash, JSON.stringify(receipt));
    }
  })();
}
function cardFacts(p) {
  const { done, total } = countItems(p.items);
  return { title: capText(p.title.replace(/\s+/g, " ").trim(), 80).text, ...total ? { done: `${done}/${total}` } : {} };
}
function assignmentIDs(p, ids) {
  requireProgress(new Set(ids).size === ids.length && ids.every((id) => p.items.some((i) => i.id === id && i.kind === "task")));
}

// shared/store-handoffs.ts
function afterRun2(db, readBinding, key, generation, child, disposition) {
  return transaction(db, true, () => {
    const i = reservedIntent(db, key);
    const prior = i?.request.label === undefined ? undefined : reservationObservation(db, i);
    afterRun(db, key, generation, child, disposition);
    if (!i || i.request.label !== undefined && generation !== i.generation)
      return;
    const observation = i.request.label === undefined ? undefined : reservationObservation(db, i);
    if (!child || disposition !== "returned" || !runControlInTransaction(db, i.generation) || i.request.label !== undefined && (prior?.state !== "pending" || observation?.state !== "returned" || observation.child !== child.sessionId)) {
      settleIntent(db, i, undefined, "dispatch-unconfirmed");
      return;
    }
    db.exec("SAVEPOINT run_binding");
    try {
      requireProgress(i.caller.sourceId === key.source && i.caller.sessionId === key.parent, "binding");
      const stored = db.prepare("SELECT CASE WHEN length(CAST(actor AS BLOB))<=16384 THEN actor END AS actor FROM sessions WHERE source=? AND id=?").get(i.caller.sourceId, i.caller.sessionId);
      requireProgress(typeof stored?.actor === "string", "binding");
      const actor = JSON.parse(stored.actor);
      requireProgress(actor.sourceId === i.caller.sourceId && actor.sessionId === i.caller.sessionId, "binding");
      const at = db.prepare("SELECT json_extract(payload,'$.dispatch.at') AS at FROM runs_rows WHERE id=?").get(i.dispatch);
      requireProgress(Number.isSafeInteger(at?.at), "corrupt");
      const rev = delegationRevision(db, readBinding, i);
      const receipt = applyMutation(db, readBinding, { op: "link", plan: i.request.plan, oid: i.bindOid, rev, child: child.sessionId, assign: i.request.assign }, actor, undefined, child, { generation: delegationControl(db).generation, messageId: key.message, callId: key.call, observedAt: new Date(Number(at.at)).toISOString() });
      db.exec("RELEASE run_binding");
      settleIntent(db, i, receipt);
    } catch (e) {
      db.exec("ROLLBACK TO run_binding; RELEASE run_binding");
      settleIntent(db, i, undefined, storageError(e).code);
    }
  });
}
function runControlInTransaction(db, generation) {
  const c = runControl(db);
  return c.enabled && c.generation === generation;
}
function handoff2(db, readBinding, value, actor, now = Date.now(), epoch, capture) {
  const r = parseReportRequest(value);
  requireProgress(r.op === "handoff");
  requireProgress(readBinding.verified && readBinding.sourceId === actor.sourceId, "source-unverified");
  const result = transaction(db, true, () => {
    requireProgress(runControl(db).enabled, "disabled");
    if (r.taskUpdate) {
      const cleanup = cleanupInstalled(db) ? cleanupState(db, actor.sourceId, r.taskUpdate.plan) : undefined;
      requireProgress(cleanup?.state !== "deleted", "not-found");
      requireProgress(cleanup?.state !== "archived", "closed");
    }
    const old = db.prepare("SELECT plan,payload_hash,receipt FROM receipts WHERE source=? AND oid=? AND json_extract(receipt,'$._handoffChild')=? LIMIT 1").get(actor.sourceId, r.oid, actor.sessionId);
    const hash = digest(canonical({ request: r, session: actor.sessionId, source: actor.sourceId }));
    if (old) {
      requireProgress(old.payload_hash === hash, "operation-reused");
      const cleanup = cleanupInstalled(db) ? cleanupState(db, actor.sourceId, String(old.plan)) : undefined;
      requireProgress(cleanup?.state !== "deleted", "not-found");
      requireProgress(cleanup?.state !== "archived", "closed");
      requireProgress(knownHandoff(db, actor.sourceId, actor.sessionId, r.oid), "not-found");
      const claim = handoff(db, r, actor, now, epoch);
      if ("error" in claim)
        return claim;
      const { _handoffChild, ...receipt } = JSON.parse(String(old.receipt));
      return receipt;
    }
    if (!r.taskUpdate)
      return handoff(db, r, actor, now, epoch);
    requireProgress(!knownHandoff(db, actor.sourceId, actor.sessionId, r.oid), "operation-reused");
    const t = r.taskUpdate;
    requireProgress(!db.prepare("SELECT 1 FROM receipts WHERE source=? AND plan=? AND oid=?").get(actor.sourceId, t.plan, r.oid), "operation-reused");
    const previous = raw(db, actor.sourceId, t.plan);
    requireProgress(previous, "not-found");
    requireProgress(previous.sessionId !== actor.sessionId, "assignment");
    const taskReceipt = applyMutation(db, readBinding, { op: "change", oid: r.oid, ...t }, actor, capture);
    const claim = handoff(db, r, actor, now, epoch);
    if ("error" in claim)
      requireProgress(false, claim.error);
    const receipt = { ...claim, taskReceipt };
    db.prepare("UPDATE receipts SET payload_hash=?,receipt=? WHERE source=? AND plan=? AND oid=?").run(hash, JSON.stringify({ ...receipt, _handoffChild: actor.sessionId }), actor.sourceId, t.plan, r.oid);
    return receipt;
  });
  if ("error" in result)
    requireProgress(false, result.error);
  return result;
}

// shared/store-history.ts
import { createHmac, randomBytes } from "node:crypto";
var taskCursorKey = randomBytes(32);
function activityTime(value) {
  return typeof value === "string" && value.length === 24 && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
}
function history(db, readBinding, source, id, cursor = 0, limit = LIMITS.pageSize, scopeCounts = false, afterRevision) {
  return transaction(db, false, () => {
    requireProgress(Number.isSafeInteger(cursor) && cursor >= 0 && Number.isInteger(limit) && limit > 0 && limit <= LIMITS.maxPageSize);
    requireProgress(raw(db, source, id), "not-found");
    if (afterRevision !== undefined)
      requireProgress(scopeCounts && Number.isSafeInteger(afterRevision) && afterRevision >= 0);
    const rows = afterRevision === undefined ? db.prepare("SELECT snapshot, actor=? AS user_cancel FROM revisions WHERE source=? AND plan=? ORDER BY revision LIMIT ? OFFSET ?").all(userCancelActor, source, id, limit + 1, cursor) : db.prepare("SELECT snapshot, actor=? AS user_cancel FROM revisions WHERE source=? AND plan=? AND revision>? AND revision<=? ORDER BY revision LIMIT ?").all(userCancelActor, source, id, afterRevision, afterRevision + limit, limit);
    return { ...metadata(db, readBinding), data: rows.slice(0, limit).map((r) => {
      const p = JSON.parse(String(r.snapshot));
      const attribution = r.user_cancel === 1 ? { actor: "user" } : {};
      return { revision: p.revision, structuralRevision: p.structuralRevision, lifecycle: p.lifecycle, reportedAt: p.reportedAt, ...scopeCounts ? { counts: countItems(p.items) } : {}, ...attribution };
    }), nextCursor: rows.length > limit ? String(cursor + limit) : null };
  });
}
function planActivity(db, readBinding, source, plan, through) {
  requireProgress(identifier2(source) && identifier2(plan) && Number.isSafeInteger(through) && through > 0);
  return transaction(db, false, () => activityRows(db, readBinding, source, plan, through));
}
function activityRows(db, readBinding, source, plan, through, first) {
  const live = db.prepare("SELECT revision FROM plans WHERE source=? AND id=?").get(source, plan);
  const cleanup = cleanupInstalled(db) ? cleanupState(db, source, plan) : undefined;
  requireProgress(live && cleanup?.state !== "deleted", "not-found");
  const cleanupRev = cleanup?.generation ?? 0;
  requireProgress(graphInteger(live.revision, 1) && graphInteger(cleanupRev), "corrupt");
  requireProgress(through <= live.revision);
  const oldest = first ?? Math.max(1, through - LIMITS.pageSize + 1);
  const revisions = db.prepare(`
    SELECT r.revision, r.actor=? AS user_cancel,
      CASE WHEN length(json_extract(r.snapshot,'$.reportedAt'))=24 THEN json_extract(r.snapshot,'$.reportedAt') END AS recorded_at,
      CASE WHEN length(json_extract(r.actor,'$.sessionId'))<=80 THEN json_extract(r.actor,'$.sessionId') END AS reporter,
      json_extract(r.actor,'$.sourceId')=r.source AS matching_actor_source,
      json_extract(r.actor,'$.sessionId')=json_extract(r.snapshot,'$.sessionId') AS coordinator,
      json_extract(r.snapshot,'$.lifecycle')='cancelled' AS cancelled,
      CASE WHEN json_extract(r.snapshot,'$.id')=r.plan AND json_extract(r.snapshot,'$.sourceId')=r.source
        AND json_extract(r.snapshot,'$.revision')=r.revision THEN 1 END AS matching_snapshot,
      c.revision AS contribution_revision,
      CASE WHEN length(CAST(c.payload AS BLOB))<=? THEN c.payload END AS contribution
    FROM revisions r LEFT JOIN contributions c ON c.source=r.source AND c.plan=r.plan AND c.revision=r.revision
    WHERE r.source=? AND r.plan=? AND r.revision BETWEEN ? AND ?
    ORDER BY r.revision DESC
  `).all(userCancelActor, LIMITS.requestBytes, source, plan, oldest, through);
  requireProgress(revisions.length === through - oldest + 1, "corrupt");
  const rows = revisions.map((r, i) => {
    const revision = through - i;
    requireProgress(r.revision === revision && r.matching_snapshot === 1, "corrupt");
    if (r.user_cancel === 1 || r.contribution_revision === null) {
      requireProgress(r.contribution_revision === null && (r.user_cancel !== 1 || r.cancelled === 1) && activityTime(r.recorded_at), "corrupt");
      return { revision, reportedAt: r.recorded_at, kind: r.user_cancel === 1 ? "user" : "unavailable" };
    }
    requireProgress(typeof r.contribution === "string", "corrupt");
    const c = JSON.parse(r.contribution);
    requireProgress(graphRecord(c) && c.revision === revision && activityTime(c.reportedAt) && identifier2(c.reporterSessionId) && c.reporterSessionId === r.reporter && r.matching_actor_source === 1 && identifier2(c.attributedSessionId) && (c.mode === "direct" && c.reporterSessionId === c.attributedSessionId || c.mode === "parent-relay" && r.coordinator === 1 && c.reporterSessionId !== c.attributedSessionId) && Array.isArray(c.itemIds) && c.itemIds.length <= 50 && c.itemIds.every(identifier2) && new Set(c.itemIds).size === c.itemIds.length, "corrupt");
    return {
      revision,
      reportedAt: c.reportedAt,
      kind: "report",
      mode: c.mode,
      reporterSessionId: c.reporterSessionId,
      attributedSessionId: c.attributedSessionId,
      itemIds: c.itemIds
    };
  });
  const storeId = db.prepare("SELECT store_id FROM meta WHERE singleton=1").get()?.store_id;
  requireProgress(identifier2(storeId), "corrupt");
  return {
    protocolVersion: VERSION,
    schemaVersion: VERSION,
    planActivity: 1,
    storeId,
    sourceBinding: { ...readBinding },
    source,
    plan,
    cleanupRev,
    rows,
    nextThrough: oldest === 1 ? null : oldest - 1
  };
}
function taskReportHistory(db, readBinding, source, plan, item, revision, cursor) {
  requireProgress(identifier2(source) && identifier2(plan) && identifier2(item) && Number.isSafeInteger(revision) && revision > 0);
  return transaction(db, false, () => {
    const live = db.prepare("SELECT revision FROM plans WHERE source=? AND id=?").get(source, plan);
    requireProgress(live, "not-found");
    requireProgress(live.revision === revision, "conflict");
    const storeId = db.prepare("SELECT store_id FROM meta WHERE singleton=1").get()?.store_id;
    requireProgress(identifier2(storeId), "corrupt");
    const cleanup = cleanupInstalled(db) ? cleanupState(db, source, plan) : undefined;
    requireProgress(cleanup?.state !== "deleted", "not-found");
    const cleanupRev = cleanup?.generation ?? 0;
    const cursorFor = (from, seed = "") => {
      const fields = [storeId, readBinding, cleanupRev, source, plan, item, revision, from, seed];
      const signature = createHmac("sha256", taskCursorKey).update(JSON.stringify(fields)).digest("hex");
      return [from, signature, ...seed ? [seed] : []].join(".");
    };
    const [position, , seed = ""] = cursor?.split(".") ?? [];
    const from = cursor === undefined ? revision : Number(position);
    requireProgress(cursor === undefined || cursor.length <= 8192 && Number.isSafeInteger(from) && from > 0 && (from < revision || from === revision && seed) && cursor === cursorFor(from, seed), "conflict");
    const lookup = db.prepare(`SELECT length(CAST(snapshot AS BLOB)) AS bytes,
      CASE WHEN length(CAST(snapshot AS BLOB))<=? THEN snapshot END AS snapshot
      FROM revisions WHERE source=? AND plan=? AND revision=?`);
    let budget = DIGEST_LIMITS.bytes;
    let complete = false;
    const samples = [];
    let itemIndex = -1;
    if (seed) {
      const prefix = "$.items[" + seed + "]";
      const row = db.prepare(`SELECT json_extract(snapshot, ?) AS id, json_extract(snapshot, ?) AS kind,
        json_extract(snapshot, ?) AS status,
        CASE WHEN json_type(snapshot, ?) = 'object' AND length(CAST(json_extract(snapshot, ?) AS BLOB)) <= 8192
          THEN json_extract(snapshot, ?) END AS blocker FROM revisions
        WHERE source=? AND plan=? AND revision=?`).get(prefix + ".id", prefix + ".kind", prefix + ".status", prefix + ".blocker", prefix + ".blocker", prefix + ".blocker", source, plan, from);
      requireProgress(row && row.id === item && row.kind === "task" && ["pending", "working", "blocked", "done", "skipped"].includes(String(row.status)), "corrupt");
      const blocker = typeof row.blocker === "string" ? JSON.parse(row.blocker) : null;
      const reason = row.status === "blocked" && validBlockerAnnotation(blocker, from) ? blocker.reason : undefined;
      samples.push({ revision: from, status: row.status, ...reason ? { reason } : {} });
    }
    let budgetBoundary = false;
    for (let rev = from - samples.length;rev >= 1 && samples.length <= LIMITS.pageSize; rev--) {
      const row = lookup.get(budget, source, plan, rev);
      if (!row || typeof row.snapshot !== "string") {
        budgetBoundary = !!row && Number(row.bytes) > budget && Number(row.bytes) <= DIGEST_LIMITS.bytes;
        break;
      }
      budget -= Number(row.bytes);
      let snapshot;
      let raw;
      try {
        raw = JSON.parse(row.snapshot);
        snapshot = validateDigestSnapshot(raw, source, plan, rev);
      } catch {
        break;
      }
      if (!snapshot)
        break;
      itemIndex = snapshot.items.findIndex((i) => i.id === item && i.kind === "task");
      const current = snapshot.items[itemIndex];
      if (!current) {
        requireProgress(rev !== revision, "not-found");
        complete = true;
        break;
      }
      const blocker = raw.items[itemIndex].blocker;
      const reason = current.status === "blocked" && validBlockerAnnotation(blocker, rev) ? blocker.reason : undefined;
      samples.push({ revision: rev, status: current.status, ...reason ? { reason } : {} });
      if (rev === 1)
        complete = true;
    }
    requireProgress(samples.length, "corrupt");
    const identity = {
      protocolVersion: VERSION,
      schemaVersion: VERSION,
      taskHistory: 1,
      storeId,
      sourceBinding: { ...readBinding },
      cleanupRev,
      source,
      plan,
      item,
      revision,
      from
    };
    if (budgetBoundary && samples.length === 1) {
      const resume = cursorFor(from, String(itemIndex));
      return { ...identity, oldest: from, complete: false, rows: [], missingAttribution: false, nextCursor: null, resume };
    }
    const page = budgetBoundary ? samples.slice(0, -1) : samples.slice(0, LIMITS.pageSize);
    const oldest = page[page.length - 1].revision;
    const nextCursor = samples.length > page.length ? cursorFor(oldest - 1) : null;
    if (nextCursor)
      complete = false;
    const activity = activityRows(db, readBinding, source, plan, from, oldest);
    const rows = page.flatMap((sample, i) => {
      const event = activity.rows[i];
      const report = event.kind === "report" && event.itemIds.includes(item) ? { mode: event.mode, reporterSessionId: event.reporterSessionId, attributedSessionId: event.attributedSessionId } : null;
      const before = samples[i + 1]?.status ?? null;
      const added = complete && i === samples.length - 1;
      if (!report && !added && (before === null || before === sample.status))
        return [];
      return [{ ...sample, before, added, report, reportedAt: event.reportedAt }];
    });
    return { ...identity, oldest, nextCursor, complete, rows, missingAttribution: activity.rows.some((row) => row.kind === "unavailable") };
  });
}
function closedPlanInsights(db, readBinding, source, plan, revision) {
  requireProgress(identifier2(source) && identifier2(plan) && Number.isSafeInteger(revision) && revision > 0);
  return transaction(db, false, () => {
    const live = db.prepare("SELECT revision,json_extract(snapshot,'$.lifecycle') AS lifecycle,json_extract(snapshot,'$.id') AS id,json_extract(snapshot,'$.sourceId') AS source,json_extract(snapshot,'$.revision') AS head FROM plans WHERE source=? AND id=?").get(source, plan);
    requireProgress(live, "not-found");
    requireProgress(live.id === plan && live.source === source && live.head === live.revision, "corrupt");
    requireProgress(live.revision === revision && live.lifecycle !== "active", "conflict");
    requireProgress(["finished", "failed", "cancelled"].includes(String(live.lifecycle)), "corrupt");
    const cleanup = cleanupInstalled(db) ? cleanupState(db, source, plan) : undefined;
    requireProgress(cleanup?.state !== "deleted", "not-found");
    const storeId = db.prepare("SELECT store_id FROM meta WHERE singleton=1").get()?.store_id;
    requireProgress(identifier2(storeId), "corrupt");
    const lookup = db.prepare(`SELECT actor=? AS user_cancel,
      CASE WHEN length(CAST(snapshot AS BLOB))<=? THEN snapshot END AS snapshot
      FROM revisions WHERE source=? AND plan=? AND revision=?`);
    let budget = DIGEST_LIMITS.bytes;
    let oldest = null, firstTime = null, lastReport = null;
    let next = null, nextWasReport = false;
    let blockedMs = 0, measuredInterval = false;
    const now = Date.now();
    for (let r = revision;r > 0 && revision - r < DIGEST_LIMITS.snapshots; r--) {
      const row = lookup.get(userCancelActor, budget, source, plan, r);
      if (typeof row?.snapshot !== "string")
        break;
      budget -= Buffer.byteLength(row.snapshot);
      let current;
      try {
        current = validateDigestSnapshot(JSON.parse(row.snapshot), source, plan, r);
      } catch {
        break;
      }
      if (!current || r === revision && current.lifecycle !== live.lifecycle)
        break;
      const report = row.user_cancel !== 1;
      if (!report && current.lifecycle !== "cancelled")
        break;
      const time = Date.parse(current.reportedAt);
      if (time > now || firstTime !== null && time > firstTime)
        break;
      if (report && nextWasReport && next && firstTime !== null && current.lifecycle === "active" && time < firstTime) {
        const endTasks = new Set(next.items.filter((i) => i.kind === "task").map((i) => i.id));
        const blocked = current.items.filter((i) => i.kind === "task" && i.status === "blocked" && endTasks.has(i.id));
        blockedMs += blocked.length * (firstTime - time);
        measuredInterval = true;
      }
      if (report)
        lastReport ??= time;
      oldest = r;
      firstTime = time;
      next = current;
      nextWasReport = report;
    }
    const span = oldest === 1 && lastReport !== null && firstTime !== null ? lastReport - firstTime : null;
    return {
      protocolVersion: VERSION,
      schemaVersion: VERSION,
      planInsights: 1,
      storeId,
      sourceBinding: { ...readBinding },
      source,
      plan,
      revision,
      cleanupRev: cleanup?.generation ?? 0,
      oldest,
      spanMs: span !== null && span > 0 && Number.isSafeInteger(span) ? span : null,
      blockedMs: measuredInterval && Number.isSafeInteger(blockedMs) ? blockedMs : null
    };
  });
}
function changeDigest(db, readBinding, request) {
  const { source, plan, to, after, cleanupRev } = request;
  requireProgress(Number.isSafeInteger(to) && to > 0 && (after === undefined || Number.isSafeInteger(after) && after > 0 && after <= to) && Number.isSafeInteger(cleanupRev) && cleanupRev >= 0);
  return transaction(db, false, () => {
    const storeId = String(db.prepare("SELECT store_id FROM meta WHERE singleton=1").get().store_id);
    requireProgress(storeId === request.storeId, "conflict");
    const live = db.prepare("SELECT revision,json_extract(snapshot,'$.lifecycle') AS lifecycle,json_extract(snapshot,'$.id') AS id,json_extract(snapshot,'$.sourceId') AS sourceId,json_extract(snapshot,'$.revision') AS snapshotRevision FROM plans WHERE source=? AND id=?").get(source, plan);
    requireProgress(live, "not-found");
    requireProgress(live.id === plan && live.sourceId === source && live.snapshotRevision === live.revision && Number.isSafeInteger(live.revision) && Number(live.revision) > 0 && ["active", "finished", "cancelled", "failed"].includes(String(live.lifecycle)), "corrupt");
    const state = cleanupInstalled(db) ? cleanupState(db, source, plan) : undefined;
    requireProgress(state?.state !== "deleted", "not-found");
    const cleanup = { state: state?.state ?? "visible", revision: Number(state?.generation ?? 0) };
    requireProgress(cleanup.revision === cleanupRev, "conflict");
    requireProgress(to <= Number(live.revision));
    const result = {
      protocolVersion: 2,
      schemaVersion: 2,
      storeId,
      sourceBinding: { ...readBinding },
      source,
      plan,
      cleanup,
      interval: { after: after ?? null, to, targetLifecycle: null, targetReportedAt: null, latestRevision: Number(live.revision), currentLifecycle: live.lifecycle, coverageStart: null, coverageEnd: null, coverageStartReportedAt: null, coverageEndReportedAt: null },
      availability: "target-unavailable",
      complete: false,
      reasons: [],
      validTarget: false,
      counts: { before: null, after: null, scope: null },
      summary: { unit: "transitions", events: emptyEvents() },
      tasks: [],
      details: { omittedTasks: false, omittedTaskCount: 0, truncated: false },
      work: { intervalSnapshots: 0, baselineLookups: 0, inputBytes: 0 }
    };
    const reason = (r) => {
      if (!result.reasons.includes(r))
        result.reasons.push(r);
    };
    const load = (revision, baseline = false) => {
      if (baseline)
        result.work.baselineLookups++;
      else
        result.work.intervalSnapshots++;
      const remaining = DIGEST_LIMITS.bytes - result.work.inputBytes;
      const row = db.prepare("SELECT length(CAST(snapshot AS BLOB)) AS bytes,CASE WHEN length(CAST(snapshot AS BLOB))<=? THEN snapshot ELSE NULL END AS snapshot FROM revisions WHERE source=? AND plan=? AND revision=?").get(remaining, source, plan, revision);
      if (!row) {
        reason("missing-snapshot");
        return null;
      }
      if (Number(row.bytes) > remaining) {
        reason("byte-bound");
        return null;
      }
      result.work.inputBytes += Number(row.bytes);
      let p = null;
      try {
        p = validateDigestSnapshot(JSON.parse(String(row.snapshot)), source, plan, revision);
      } catch {}
      if (!p)
        reason("invalid-snapshot");
      return p;
    };
    const target = load(to);
    if (!target)
      return result;
    result.validTarget = true;
    result.interval.targetLifecycle = target.lifecycle;
    result.interval.targetReportedAt = target.reportedAt;
    result.interval.coverageStart = result.interval.coverageEnd = to;
    result.interval.coverageStartReportedAt = result.interval.coverageEndReportedAt = target.reportedAt;
    result.counts.after = countItems(target.items);
    if (after === undefined) {
      result.availability = "initial";
      result.complete = true;
      return result;
    }
    const baseline = after === to ? target : load(after, true);
    result.availability = baseline ? "comparison" : "baseline-unavailable";
    if (baseline)
      result.counts = endpointCounts(baseline, target);
    let newer = target;
    while (newer.revision > after) {
      if (result.work.intervalSnapshots >= DIGEST_LIMITS.snapshots) {
        reason("revision-bound");
        break;
      }
      const expected = newer.revision - 1;
      let older;
      if (expected === after) {
        result.work.intervalSnapshots++;
        older = baseline;
      } else
        older = load(expected);
      if (!older) {
        if (expected !== after)
          reason("gap");
        break;
      }
      if (older.reportedAt > newer.reportedAt || older.structuralRevision > newer.structuralRevision || newer.structuralRevision - older.structuralRevision > 1) {
        reason("invalid-snapshot");
        break;
      }
      aggregatePair(result, older, newer, target);
      newer = older;
      result.interval.coverageStart = older.revision;
      result.interval.coverageStartReportedAt = older.reportedAt;
    }
    result.complete = !!baseline && newer.revision === after;
    return capDigest(result);
  });
}

// shared/store-lists.ts
function recordedDirectorySpelling(value) {
  return windows ? value.replaceAll("\\", "/").replace(/^[a-z]:/i, (drive) => drive.toUpperCase()) : value;
}
function directoryFilter(value) {
  return value === undefined ? undefined : recordedDirectorySpelling(value);
}
function directoryExpression(expression, native) {
  if (!native)
    return expression;
  const separators = `replace(${expression},char(92),'/')`;
  return `(CASE WHEN substr(${expression},1,1) GLOB '[A-Za-z]' AND substr(${expression},2,1)=':' THEN upper(substr(${expression},1,1))||substr(${separators},2) ELSE ${separators} END)`;
}
function directoryMatch(native = windows) {
  const session = (id) => `s.source=plans.source AND s.id=${id} AND ${directoryExpression("json_extract(s.actor,'$.directory')", native)} IN (?,?)`;
  return `(${directoryExpression("json_extract(plans.snapshot,'$.directory')", native)} IN (?,?)
  OR EXISTS(SELECT 1 FROM sessions s WHERE ${session("json_extract(plans.snapshot,'$.sessionId')")})
  OR EXISTS(SELECT 1 FROM json_each(plans.snapshot,'$.links') j CROSS JOIN sessions s WHERE ${session("json_extract(j.value,'$.sessionId')")})
  OR EXISTS(SELECT 1 FROM contributions c CROSS JOIN sessions s WHERE c.source=plans.source AND c.plan=plans.id AND ${session("json_extract(c.payload,'$.attributedSessionId')")}))`;
}
function directoryMatchParameters(first, second) {
  return Array.from({ length: 4 }, () => [first, second]).flat();
}
var OPEN_SPEC_CANDIDATE_LIMITS = { pageSize: LIMITS.maxPageSize, firstPassPages: 4, secondPassPages: 10 };
function mentionCandidates(db, readBinding, directory, alive = () => true) {
  requireProgress(directory === null || typeof directory === "string" && directory.length <= 4096 && !directory.includes("\x00"));
  const started = performance.now();
  return transaction(db, false, () => {
    const storeId = db.prepare("SELECT store_id FROM meta WHERE singleton=1").get()?.store_id;
    requireProgress(typeof storeId === "string" && storeId.length > 0, "corrupt");
    const r = { storeId, binding: { ...readBinding }, candidates: [], limited: false, work: { planSlots: 0, sessionSlots: 0, inputBytes: 0 } };
    const checkpoint = () => {
      requireProgress(alive(), "storage");
      if (performance.now() - started >= 500) {
        r.limited = true;
        return false;
      }
      return true;
    };
    const normalized = directoryFilter(directory ?? undefined), projects = new Set;
    let sessionsComplete = false, projectUnknown = false;
    if (normalized !== undefined && readBinding.verified && readBinding.sourceId) {
      let after = "";
      const next = db.prepare("SELECT id,length(CAST(actor AS BLOB)) AS bytes,CASE WHEN length(CAST(actor AS BLOB))<=16384 THEN actor END AS actor FROM sessions WHERE source=? AND id>? ORDER BY id LIMIT 1");
      while (r.work.sessionSlots < 512 && checkpoint()) {
        const row = next.get(readBinding.sourceId, after);
        if (!row) {
          sessionsComplete = true;
          break;
        }
        r.work.sessionSlots++;
        after = String(row.id);
        if (typeof row.actor !== "string" || r.work.inputBytes + Number(row.bytes) > 16 * 1024 * 1024) {
          r.limited = true;
          break;
        }
        r.work.inputBytes += Number(row.bytes);
        let a;
        try {
          a = JSON.parse(row.actor);
        } catch {
          throw new ProgressError("corrupt");
        }
        requireProgress(a.sourceId === readBinding.sourceId && a.sessionId === row.id && typeof a.directory === "string", "corrupt");
        if (directoryFilter(a.directory) === normalized) {
          if (typeof a.projectId === "string" && a.projectId.length > 0 && a.projectId.length <= 4096)
            projects.add(a.projectId);
          else
            projectUnknown = true;
        }
      }
      if (!sessionsComplete)
        r.limited = true;
    }
    const project = sessionsComplete && !projectUnknown && projects.size === 1 ? [...projects][0] : undefined;
    let source = "", id = "";
    const installed = cleanupInstalled(db);
    const next = db.prepare("SELECT source,id,revision,length(CAST(snapshot AS BLOB)) AS bytes FROM plans WHERE (source,id)>(?,?) ORDER BY source,id LIMIT 1");
    const snapshot = db.prepare("SELECT CASE WHEN length(CAST(snapshot AS BLOB))<=? THEN snapshot END AS snapshot FROM plans WHERE source=? AND id=?");
    let exhausted = false;
    while (r.work.planSlots < 512 && checkpoint()) {
      const row = next.get(source, id);
      if (!row) {
        exhausted = true;
        break;
      }
      r.work.planSlots++;
      source = String(row.source);
      id = String(row.id);
      requireProgress(identifier2(source) && identifier2(id), "corrupt");
      const state = installed ? cleanupState(db, source, id) : undefined;
      if (state && state.state !== "visible")
        continue;
      const bytes = Number(row.bytes);
      if (bytes > 1024 * 1024) {
        r.limited = true;
        continue;
      }
      if (r.work.inputBytes + bytes > 16 * 1024 * 1024) {
        r.limited = true;
        break;
      }
      const text = snapshot.get(Math.min(1024 * 1024, 16 * 1024 * 1024 - r.work.inputBytes), source, id)?.snapshot;
      requireProgress(typeof text === "string", "corrupt");
      r.work.inputBytes += bytes;
      let p;
      try {
        p = JSON.parse(text);
      } catch {
        throw new ProgressError("corrupt");
      }
      if (!validateDigestSnapshot(p, source, id, Number(row.revision)) || typeof p.title !== "string" || !p.title.trim() || p.title.length > 256 || typeof p.directory !== "string" || p.directory.length > 4096 || !Array.isArray(p.links) || p.links.length > 64) {
        r.limited = true;
        continue;
      }
      const verified = db.prepare("SELECT verified FROM sources WHERE id=?").get(source)?.verified === 1;
      const locality = normalized !== undefined && directoryFilter(p.directory) === normalized ? 0 : project && verified && source === readBinding.sourceId && p.projectId === project ? 1 : 2;
      r.candidates.push({ plan: summary(db, p), verified, locality });
    }
    r.limited ||= !exhausted;
    return r;
  });
}
function list(db, readBinding, options = {}) {
  return transaction(db, false, () => {
    const limit = options.limit ?? LIMITS.pageSize;
    const cursor = options.cursor ?? 0;
    requireProgress(options.archived === undefined || options.archived === "exclude" || options.archived === "only");
    const installed = cleanupInstalled(db);
    const cleanupWhere = installed ? ` AND ${options.archived === "only" ? "" : "NOT "}EXISTS(SELECT 1 FROM cleanup_state cs WHERE cs.source=plans.source AND cs.plan=plans.id AND cs.state='archived')` : options.archived === "only" ? " AND 0" : "";
    requireProgress(Number.isSafeInteger(cursor) && cursor >= 0 && Number.isInteger(limit) && limit > 0 && limit <= LIMITS.maxPageSize);
    const where = ["(? IS NULL OR source=?)", `(? IS NULL OR json_extract(snapshot,'$.sessionId')=? OR EXISTS(SELECT 1 FROM json_each(plans.snapshot,'$.links') j WHERE json_extract(j.value,'$.sessionId')=?) OR EXISTS(SELECT 1 FROM contributions c WHERE c.source=plans.source AND c.plan=plans.id AND json_extract(c.payload,'$.attributedSessionId')=?))`, `(? IS NULL OR ${directoryMatch()})`].join(" AND ");
    const directory = directoryFilter(options.directory) ?? null;
    const rows = db.prepare(`SELECT snapshot FROM plans WHERE ${where}${cleanupWhere} ORDER BY source,id LIMIT ? OFFSET ?`).all(options.source ?? null, options.source ?? null, options.session ?? null, options.session ?? null, options.session ?? null, options.session ?? null, directory, ...directoryMatchParameters(directory, directory), limit + 1, cursor);
    const binding = readBinding;
    const childRollup = options.childPlans && binding.verified && binding.sourceId && db.prepare("SELECT verified FROM sources WHERE id=?").get(binding.sourceId)?.verified === 1 ? childPlanRollups(db, binding.sourceId) : null;
    const data = rows.slice(0, limit).map((r) => {
      const plan = summary(db, JSON.parse(String(r.snapshot)));
      const childPlans = plan.sourceId === binding.sourceId ? childRollup?.(plan.id) : undefined;
      return childPlans ? { ...plan, childPlans } : plan;
    });
    return { ...metadata(db, readBinding), data, nextCursor: rows.length > limit ? String(cursor + limit) : null };
  });
}
function openSpecCandidates(db, readBinding, r) {
  return transaction(db, false, () => {
    const { pageSize, firstPassPages, secondPassPages } = r;
    requireProgress(Number.isInteger(pageSize) && pageSize > 0 && pageSize <= OPEN_SPEC_CANDIDATE_LIMITS.pageSize && Number.isInteger(firstPassPages) && firstPassPages >= 0 && firstPassPages <= OPEN_SPEC_CANDIDATE_LIMITS.firstPassPages && Number.isInteger(secondPassPages) && secondPassPages >= 0 && secondPassPages <= OPEN_SPEC_CANDIDATE_LIMITS.secondPassPages);
    requireProgress(matchesReadBinding(readBinding, r.binding) && db.prepare("SELECT store_id FROM meta WHERE singleton=1").get()?.store_id === r.storeId, "binding");
    const { sourceId, verified } = r.binding;
    requireProgress(verified && sourceId !== null && db.prepare("SELECT verified FROM sources WHERE id=?").get(sourceId)?.verified === 1, "source-unverified");
    const installed = cleanupInstalled(db);
    const first = recordedDirectorySpelling(r.directories[0]);
    const second = directoryFilter(r.directories[1]) ?? first;
    const candidates = [];
    const seen = new Set;
    let limited = false, failed = false, readPage = false;
    for (const local of [true, false]) {
      const pages = local ? firstPassPages : secondPassPages;
      for (const archived of [false, true]) {
        if (!installed && archived)
          continue;
        try {
          if (!pages) {
            if (!local)
              limited = true;
            continue;
          }
          const cleanupJoin = installed ? " LEFT JOIN cleanup_state cs ON cs.source=plans.source AND cs.plan=plans.id" : "";
          const membership = installed ? archived ? " AND cs.state='archived'" : " AND (cs.state IS NULL OR cs.state='visible')" : "";
          const statement = db.prepare(`SELECT plans.id, plans.revision,
            json_extract(plans.snapshot,'$.title') AS title,
            json_extract(plans.snapshot,'$.reportedAt') AS reported_at,
            json_extract(plans.snapshot,'$.lifecycle') AS lifecycle,
            json_extract(plans.snapshot,'$.document.canonicalPath') AS canonical_path,
            json_extract(plans.snapshot,'$.document.captureId') AS capture_id,
            json_extract(plans.snapshot,'$.boundCanonicalPath') AS bound_path,
            ${installed ? "cs.state, cs.generation" : "NULL AS state, NULL AS generation"}
            FROM plans${cleanupJoin} WHERE plans.source=?${membership}${local ? ` AND ${directoryMatch()}` : ""}
            ORDER BY plans.id LIMIT ? OFFSET ?`);
          for (let page = 0;page < pages; page++) {
            const rows = statement.all(sourceId, ...local ? directoryMatchParameters(first, second) : [], pageSize + 1, page * pageSize);
            for (const row of rows.slice(0, pageSize)) {
              const { id, revision, title, reported_at: reportedAt, lifecycle, canonical_path: canonicalPath } = row;
              requireProgress(typeof id === "string" && typeof revision === "number", "corrupt");
              if (seen.has(id))
                continue;
              if (!row.capture_id || typeof canonicalPath !== "string" || !canonicalPath || row.bound_path !== canonicalPath)
                continue;
              requireProgress(typeof title === "string" && typeof reportedAt === "string" && (lifecycle === "active" || lifecycle === "finished" || lifecycle === "failed" || lifecycle === "cancelled"), "corrupt");
              seen.add(id);
              const cleanup = row.state == null ? undefined : { state: archived ? "archived" : "visible", revision: Number(row.generation) };
              candidates.push({ id, sourceId, revision, title, reportedAt, lifecycle, canonicalPath, cleanup });
            }
            readPage = true;
            if (rows.length <= pageSize)
              break;
            if (!local && page === pages - 1)
              limited = true;
          }
        } catch (error) {
          if (!readPage)
            throw error;
          failed = true;
        }
      }
    }
    return { candidates, limited, failed };
  });
}
function currentOpenSpecCandidates(db, candidates) {
  return transaction(db, false, () => {
    const installed = cleanupInstalled(db);
    const revision = db.prepare("SELECT revision FROM plans WHERE source=? AND id=?");
    const current = new Set;
    for (const p of candidates) {
      const row = revision.get(p.sourceId, p.id);
      const cleanup = installed ? cleanupState(db, p.sourceId, p.id) : undefined;
      if (row?.revision === p.revision && cleanup?.state !== "deleted" && (cleanup?.generation ?? 0) === (p.cleanup?.revision ?? 0))
        current.add(p.id);
    }
    return current;
  });
}

// shared/store-open.ts
import { randomUUID as randomUUID4 } from "node:crypto";
import { chmodSync, closeSync as closeSync4, fstatSync as fstatSync2, lstatSync as lstatSync5, openSync as openSync4, realpathSync as realpathSync5 } from "node:fs";
import path6 from "node:path";
import { DatabaseSync as DatabaseSync2 } from "node:sqlite";
import { pathToFileURL } from "node:url";
var SCHEMA = `
CREATE TABLE meta(singleton INTEGER PRIMARY KEY CHECK(singleton=1), store_id TEXT NOT NULL UNIQUE, enabled INTEGER NOT NULL CHECK(enabled IN(0,1)), product TEXT NOT NULL CHECK(product='openchamber-agent-progress'));
CREATE TABLE sources(id TEXT PRIMARY KEY, config_root TEXT NOT NULL, data_root TEXT NOT NULL, verified INTEGER NOT NULL CHECK(verified IN(0,1)), UNIQUE(config_root,data_root));
CREATE TABLE plans(source TEXT NOT NULL REFERENCES sources(id), id TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>0), snapshot TEXT NOT NULL CHECK(json_valid(snapshot)), PRIMARY KEY(source,id));
CREATE TABLE revisions(source TEXT NOT NULL, plan TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>0), snapshot TEXT NOT NULL CHECK(json_valid(snapshot)), actor TEXT NOT NULL CHECK(json_valid(actor)), PRIMARY KEY(source,plan,revision), FOREIGN KEY(source,plan) REFERENCES plans(source,id));
CREATE TABLE receipts(source TEXT NOT NULL REFERENCES sources(id), plan TEXT NOT NULL, oid TEXT NOT NULL, payload_hash TEXT NOT NULL, receipt TEXT NOT NULL CHECK(json_valid(receipt)), PRIMARY KEY(source,plan,oid));
CREATE TABLE sessions(source TEXT NOT NULL REFERENCES sources(id), id TEXT NOT NULL, actor TEXT NOT NULL CHECK(json_valid(actor)), PRIMARY KEY(source,id));
CREATE TABLE chunks(source TEXT NOT NULL REFERENCES sources(id), plan TEXT NOT NULL, owner TEXT NOT NULL, upload TEXT NOT NULL, chunk INTEGER NOT NULL CHECK(chunk>=0 AND chunk<32), expected INTEGER NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)), PRIMARY KEY(source,plan,owner,upload,chunk));
CREATE TABLE captures(id INTEGER PRIMARY KEY, source TEXT NOT NULL, plan TEXT NOT NULL, revision INTEGER NOT NULL, hash TEXT NOT NULL, text TEXT NOT NULL, captured_at TEXT NOT NULL, canonical_path TEXT NOT NULL);
CREATE TABLE contributions(source TEXT NOT NULL, plan TEXT NOT NULL, revision INTEGER NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)), PRIMARY KEY(source,plan,revision), FOREIGN KEY(source,plan,revision) REFERENCES revisions(source,plan,revision));
PRAGMA user_version=2;`;
var freshStoreToken = Symbol("fresh-store-initialization");
var storeObject = (s) => [s.dev, s.ino, s.birthtimeNs].join(":");
var MIN_DATABASE_BYTES = 512n;
function needsStoreObject(stat, directory) {
  requireProgress((directory ? stat.isDirectory() : stat.isFile() && stat.nlink === 1n) && (!windows || stat.ino !== 0n) && (windows || stat.uid === BigInt(process.getuid?.() ?? -1) && (stat.mode & 0o777n) === (directory ? 0o700n : 0o600n)), "binding");
}
function windowsStoreIdentity(file, stat, optional = false) {
  const canonical = windowsPath(file, optional);
  if (optional || canonical !== file) {
    const fresh = lstatSync5(canonical, { bigint: true });
    if (optional)
      needsStoreObject(fresh, false);
    requireProgress(storeObject(fresh) === storeObject(stat), "binding");
  }
}
function hasDatabaseHeader(file) {
  const address = pathToFileURL(file);
  address.searchParams.set("immutable", "1");
  let probe;
  try {
    probe = new DatabaseSync2(address, { readOnly: true });
    probe.prepare("PRAGMA user_version").get();
    return true;
  } catch (e) {
    const { errcode, message = "" } = e;
    if (errcode === 26 || /not a database/i.test(message))
      return false;
    if (errcode === 11 || /malformed/i.test(message))
      return true;
    throw e;
  } finally {
    probe?.close();
  }
}
function admitStoreFilesystem(file, allowMissing = false) {
  try {
    if (windows)
      file = windowsPath(file, true);
    requireProgress(path6.isAbsolute(file), "binding");
    const directory = path6.dirname(file), parent = lstatSync5(directory, { bigint: true });
    needsStoreObject(parent, true);
    if (windows)
      windowsStoreIdentity(directory, parent);
    else
      requireProgress(realpathSync5(directory) === directory, "binding");
    const database = lstatSync5(file, { bigint: true, throwIfNoEntry: false });
    requireProgress(database || allowMissing, "not-found");
    for (const suffix of SQLITE_SIDECAR_SUFFIXES) {
      const sidecar = file + suffix, stat = lstatSync5(sidecar, { bigint: true, throwIfNoEntry: false });
      if (!stat)
        continue;
      needsStoreObject(stat, false);
      if (windows)
        withOptionalSqliteSidecar(file, sidecar, () => windowsStoreIdentity(sidecar, stat, true), () => windowsStoreIdentity(directory, parent));
    }
    if (!database)
      return { file, identity: null };
    needsStoreObject(database, false);
    const identity = storeObject(database);
    const sound = database.size >= MIN_DATABASE_BYTES && hasDatabaseHeader(file);
    const checked = lstatSync5(file, { bigint: true });
    needsStoreObject(checked, false);
    requireProgress(storeObject(checked) === identity, "binding");
    requireProgress(sound, "corrupt");
    return { file, identity: `${storeObject(parent)}/${identity}` };
  } catch (e) {
    throw e instanceof PlatformError ? e : storageError(e);
  }
}
function openStore(file, options, fresh) {
  let db, filesystemIdentity = null;
  try {
    if (fresh) {
      requirePlatformWriteBoundary();
      requireProgress(fresh.token === freshStoreToken && storeObject(lstatSync5(file, { bigint: true })) === fresh.object, "binding");
      const directory = path6.dirname(file);
      needsStoreObject(lstatSync5(directory, { bigint: true }), true);
      if (!windows)
        requireProgress(realpathSync5(directory) === directory, "binding");
    } else {
      const admission = admitStoreFilesystem(file, options.create === true && !options.readOnly);
      file = admission.file;
      filesystemIdentity = admission.identity;
    }
    const existed = !!fresh || filesystemIdentity !== null;
    db = new DatabaseSync2(file, { readOnly: options.readOnly ?? false });
    if (fresh)
      requireProgress(storeObject(lstatSync5(file, { bigint: true })) === fresh.object, "binding");
    else if (existed) {
      const opened = lstatSync5(file, { bigint: true });
      needsStoreObject(opened, false);
      requireProgress(`${storeObject(lstatSync5(path6.dirname(file), { bigint: true }))}/${storeObject(opened)}` === filesystemIdentity, "binding");
    }
    if (!existed) {
      if (windows)
        requireProgress(privatePaths([file]), "binding");
      else
        chmodSync(file, 384);
    }
    db.exec(`PRAGMA busy_timeout=${Math.max(0, Math.min(5000, options.busyMs ?? 1000))}; PRAGMA foreign_keys=ON;`);
    const version = Number(db.prepare("PRAGMA user_version").get().user_version);
    if (!existed || fresh) {
      db.exec("BEGIN IMMEDIATE");
      try {
        db.exec(SCHEMA);
        db.prepare("INSERT INTO meta VALUES(1,?,?,'openchamber-agent-progress')").run(fresh?.storeId ?? randomUUID4(), fresh ? 0 : 1);
        installReceiptIndex(db);
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    } else
      requireProgress(version === VERSION, "schema");
    requireProgress(db.prepare("PRAGMA table_info(meta)").all().some((r) => r.name === "product"), "corrupt");
    requireProgress(db.prepare("SELECT product FROM meta WHERE singleton=1").get()?.product === "openchamber-agent-progress", "corrupt");
    transaction(db, false, () => receiptIndexInstalled(db));
    return { db, file, filesystemIdentity };
  } catch (e) {
    db?.close();
    if (e instanceof PlatformError)
      throw e;
    throw storageError(e);
  }
}
function createFresh(file, options, open) {
  requirePlatformWriteBoundary();
  requirePlatformStoreFence(file);
  requireProgress(identifier2(options.storeId) && typeof options.validate === "function", "binding");
  const parent = path6.dirname(file), sidecars = SQLITE_SIDECAR_SUFFIXES.map((s) => file + s);
  const directory = (() => {
    options.validate();
    requireProgress(path6.isAbsolute(file) && path6.resolve(file) === file && path6.basename(file) === "progress.sqlite", "binding");
    if (windows)
      requireProgress(windowsPaths([parent, file, ...sidecars], true, file).every((p, i) => p === [parent, file, ...sidecars][i]), "binding");
    else
      requireProgress(realpathSync5(parent) === parent, "binding");
    const stat = lstatSync5(parent, { bigint: true });
    requireProgress(stat.isDirectory() && !stat.isSymbolicLink() && privatePaths([parent]), "binding");
    requireProgress(![file, ...sidecars].some((p) => lstatSync5(p, { throwIfNoEntry: false })), "binding");
    return storeObject(stat);
  })();
  requirePlatformWriteBoundary(STEP_HEADROOM_MS);
  const fd = openSync4(file, "wx", 384);
  const reserved = (() => {
    try {
      return storeObject(fstatSync2(fd, { bigint: true }));
    } finally {
      closeSync4(fd);
    }
  })();
  if (windows)
    windowsPaths([parent, file, ...sidecars], true, file);
  const stat = lstatSync5(file, { bigint: true });
  requireProgress(storeObject(lstatSync5(parent, { bigint: true })) === directory && storeObject(stat) === reserved && stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1n && stat.size === 0n && privatePaths([parent, file]) && !sidecars.some((p) => lstatSync5(p, { throwIfNoEntry: false })), "binding");
  requirePlatformWriteBoundary();
  const store = open({ token: freshStoreToken, storeId: options.storeId, object: reserved });
  try {
    syncDirectory(parent);
    return store;
  } catch (e) {
    store.close();
    throw e;
  }
}

// shared/store-reads.ts
function planRelations(db, readBinding, r) {
  return transaction(db, false, () => {
    requireProgress(identifier2(r.source) && identifier2(r.plan) && graphInteger(r.revision, 1) && graphInteger(r.cleanupRev));
    requireProgress(matchesReadBinding(readBinding, r.binding) && db.prepare("SELECT store_id FROM meta WHERE singleton=1").get()?.store_id === r.storeId, "conflict");
    const row = db.prepare("SELECT revision FROM plans WHERE source=? AND id=?").get(r.source, r.plan);
    const state = cleanupInstalled(db) ? cleanupState(db, r.source, r.plan) : undefined;
    requireProgress(row && state?.state !== "deleted", "not-found");
    requireProgress(row.revision === r.revision && (state?.generation ?? 0) === r.cleanupRev, "conflict");
    return relationsAt(db, readBinding, r);
  });
}
function relationsAt(db, readBinding, { source, plan, revision, cleanupRev }) {
  if (!readBinding.verified || db.prepare("SELECT verified FROM sources WHERE id=?").get(source)?.verified !== 1)
    return null;
  return projectPlanRelations(db, { source, plan, revision, cleanupRev });
}
function planGraph(db, readBinding, r) {
  return transaction(db, false, () => {
    requireProgress(identifier2(r.storeId) && identifier2(r.source) && identifier2(r.plan) && graphInteger(r.revision, 1) && graphInteger(r.cleanupRev));
    requireProgress(r.binding && r.binding.sourceId === readBinding.sourceId && r.binding.verified === readBinding.verified, "conflict");
    const meta = db.prepare("SELECT CASE WHEN length(store_id)<=80 THEN store_id END AS store_id FROM meta WHERE singleton=1").get();
    requireProgress(meta?.store_id === r.storeId, "conflict");
    const state = cleanupInstalled(db) ? cleanupState(db, r.source, r.plan) : undefined;
    requireProgress(state?.state !== "deleted", "not-found");
    const row = db.prepare("SELECT revision, CASE WHEN length(CAST(snapshot AS BLOB))<=? THEN snapshot END AS snapshot FROM plans WHERE source=? AND id=?").get(GRAPH_LIMITS.inputBytes, r.source, r.plan);
    requireProgress(row, "not-found");
    graphCheck(typeof row.snapshot === "string");
    let p;
    try {
      p = JSON.parse(row.snapshot);
    } catch {
      throw new ProgressError("corrupt");
    }
    graphCheck(graphRecord(p) && p.id === r.plan && p.sourceId === r.source && p.revision === row.revision);
    graphCheck(graphInteger(p.revision, 1) && graphInteger(p.structuralRevision, 1) && p.structuralRevision <= p.revision);
    const generation = state?.generation ?? 0;
    graphCheck(graphInteger(generation) && (!state || state.state === "visible" || state.state === "archived"));
    requireProgress(p.revision === r.revision && generation === r.cleanupRev, "conflict");
    const items = graphItems(p.items);
    return {
      protocolVersion: 2,
      schemaVersion: 2,
      planGraph: 1,
      storeId: r.storeId,
      sourceBinding: { ...readBinding },
      source: r.source,
      plan: r.plan,
      revision: p.revision,
      structuralRevision: p.structuralRevision,
      cleanup: { state: state?.state === "archived" ? "archived" : "visible", revision: generation },
      complete: true,
      itemCount: items.length,
      items
    };
  });
}
function detailPage(db, readBinding, source, id, page, snapshotBytes, relations = false) {
  return transaction(db, false, () => {
    if (snapshotBytes !== undefined) {
      const row = db.prepare("SELECT length(CAST(snapshot AS BLOB)) AS bytes FROM plans WHERE source=? AND id=?").get(source, id);
      requireProgress(row, "not-found");
      requireProgress(Number(row.bytes) <= snapshotBytes, "storage");
    }
    requireProgress(Number.isSafeInteger(page) && page >= 0);
    const p = raw(db, source, id);
    requireProgress(p, "not-found");
    const start = page * LIMITS.pageSize;
    const rows = snapshotBytes === undefined ? db.prepare("SELECT payload FROM contributions WHERE source=? AND plan=? ORDER BY revision LIMIT ? OFFSET ?").all(source, id, LIMITS.pageSize + 1, start) : db.prepare(`
          SELECT r.revision, r.actor=? AS user_cancel, c.revision AS contribution_revision,
            CASE WHEN length(CAST(c.payload AS BLOB))<=16384 THEN c.payload END AS payload
          FROM revisions r LEFT JOIN contributions c ON c.source=r.source AND c.plan=r.plan AND c.revision=r.revision
          WHERE r.source=? AND r.plan=? AND r.revision>? ORDER BY r.revision LIMIT ?
        `).all(userCancelActor, source, id, start, LIMITS.pageSize + 1);
    if (snapshotBytes !== undefined)
      for (const [i, r] of rows.entries()) {
        requireProgress(r.revision === start + i + 1, "conflict");
        if (r.user_cancel === 1)
          requireProgress(r.contribution_revision === null, "conflict");
        else {
          requireProgress(r.contribution_revision !== null, "conflict");
          requireProgress(typeof r.payload === "string", "storage");
        }
      }
    const contributions = [], userCancelRevisions = [];
    for (const r of rows.slice(0, LIMITS.pageSize)) {
      if (r.user_cancel === 1)
        userCancelRevisions.push(Number(r.revision));
      else
        contributions.push(JSON.parse(String(r.payload)));
    }
    const plan = summary(db, p);
    const pageItems = p.items.slice(start, start + LIMITS.pageSize);
    const origins = snapshotBytes === undefined ? discoveryOrigins(db, source, id, pageItems.map((i) => i.id)) : new Map;
    return {
      ...metadata(db, readBinding),
      ...snapshotBytes === undefined ? {} : { assembly: { itemCount: p.items.length, userCancelRevisions } },
      plan,
      links: p.links,
      ...relations && page === 0 ? { planRelations: relationsAt(db, readBinding, { source, plan: id, revision: p.revision, cleanupRev: plan.cleanup?.revision ?? 0 }) } : {},
      items: { data: pageItems.map((i) => {
        const { blocker, ...base } = i;
        const origin = origins.get(i.id);
        const item = origin ? { ...base, discoveredFrom: origin } : base;
        return p.lifecycle === "active" && i.kind === "task" && i.status === "blocked" && validBlockerAnnotation(blocker, p.revision) ? { ...item, blocker } : item;
      }), nextCursor: p.items.length > start + LIMITS.pageSize ? String(page + 1) : null },
      contributions: { data: contributions, nextCursor: rows.length > LIMITS.pageSize ? String(page + 1) : null }
    };
  });
}
function document(db, readBinding, source, id, cursor = 0, captureId) {
  return transaction(db, false, () => {
    requireProgress(Number.isSafeInteger(cursor) && cursor >= 0);
    const p = raw(db, source, id);
    requireProgress(p, "not-found");
    if (captureId !== undefined)
      requireProgress(Number.isSafeInteger(captureId) && captureId > 0);
    const chosen = captureId ?? p.document.captureId;
    const capture = chosen === undefined ? undefined : db.prepare("SELECT * FROM captures WHERE id=? AND source=? AND plan=?").get(chosen, source, id);
    if (captureId !== undefined)
      requireProgress(capture, "not-found");
    const historical = capture && chosen !== p.document.captureId;
    const envelope = metadata(db, readBinding);
    if (historical)
      envelope.diagnostics.push("historical-capture");
    const document = historical ? { state: "captured", path: String(capture.canonical_path), canonicalPath: String(capture.canonical_path), captureId: Number(capture.id), hash: String(capture.hash), capturedAt: String(capture.captured_at), checklistSynchronized: false, currentFile: "not-rechecked" } : p.document;
    const chars = capture ? Array.from(String(capture.text)) : null;
    return { ...envelope, document, text: chars ? chars.slice(cursor, cursor + 16384).join("") : null, nextCursor: chars && chars.length > cursor + 16384 ? String(cursor + 16384) : null };
  });
}

// shared/store.ts
class Store {
  db;
  file;
  filesystemIdentity;
  readOnly;
  readBinding = { sourceId: null, verified: false };
  constructor(file, options = {}, fresh) {
    this.readOnly = options.readOnly ?? false;
    const opened = openStore(file, options, fresh);
    this.db = opened.db;
    this.file = opened.file;
    this.filesystemIdentity = opened.filesystemIdentity;
  }
  static createFresh(file, options) {
    return createFresh(file, options, (fresh) => new Store(file, {}, fresh));
  }
  close() {
    this.db.close();
  }
  installSubagentRuns() {
    return this.transaction(true, () => {
      installReceiptIndex(this.db);
      installRuns(this.db);
    });
  }
  subagentRunsAvailable() {
    return this.transaction(false, () => runsInstalled(this.db));
  }
  subagentRunStorage() {
    return this.transaction(false, () => runStorageCompatibility(this.db));
  }
  runControl() {
    return this.transaction(false, () => runControl(this.db));
  }
  beginRunObservation() {
    return this.transaction(true, () => beginObservation(this.db));
  }
  runObservationEpoch() {
    return this.transaction(false, () => observationEpoch(this.db));
  }
  runObservationInterrupted(epoch) {
    return this.transaction(false, () => observationInterrupted(this.db, epoch));
  }
  runCaptureUnavailable() {
    return this.transaction(true, () => runCaptureUnavailable(this.db));
  }
  beforeRun(key, actor, tool, input, at, epoch) {
    return this.transaction(true, () => beforeRun(this.db, key, actor, tool, input, at, epoch));
  }
  afterRun(key, generation, child, disposition) {
    return afterRun2(this.db, this.readBinding, key, generation, child, disposition);
  }
  declareDelegation(value, actor) {
    const r = parseRequest(value);
    requireProgress(r.op === "delegate");
    return this.transaction(true, () => declareIntent(this.db, r, actor, () => validateDeclarationMutation(this.db, this.readBinding, r, actor)));
  }
  delegationRefusals(sourceId, sessionId) {
    return this.transaction(false, () => delegationRefusals(this.db, this.readBinding, sourceId, sessionId));
  }
  assertReportable(sourceId, plan, handoff = false) {
    if (handoff)
      requireProgress(this.readBinding.verified && this.readBinding.sourceId === sourceId, "source-unverified");
    this.transaction(false, () => {
      requireProgress(Boolean(this.db.prepare("SELECT enabled FROM meta WHERE singleton=1").get().enabled), "disabled");
      const state = cleanupInstalled(this.db) ? cleanupState(this.db, sourceId, plan) : undefined;
      requireProgress(state?.state !== "deleted", "not-found");
      requireProgress(state?.state !== "archived", "closed");
    });
  }
  handoff(value, actor, now, epoch, capture) {
    return handoff2(this.db, this.readBinding, value, actor, now, epoch, capture);
  }
  observeExecution(event, epoch) {
    return this.transaction(true, () => {
      const observed = epoch === undefined ? observationEpoch(this.db) : observationInterrupted(this.db, epoch) ? beginObservation(this.db) : epoch;
      return observeExecution(this.db, event, observed) ?? observed;
    });
  }
  subagentRuns(request, now) {
    return this.transaction(false, () => readRuns(this.db, this.readBinding, request, now));
  }
  requestRunReconciliation(request) {
    return this.transaction(true, () => requestReconciliation(this.db, this.readBinding, request));
  }
  dismissRunLoss(request, now) {
    return this.transaction(true, () => dismissLoss(this.db, this.readBinding, request, now));
  }
  pendingRunRecovery(source) {
    return this.transaction(false, () => pendingRecovery(this.db, source));
  }
  pendingRunRecoveryAt(source, directory, after = 0, held = []) {
    return this.transaction(false, () => pendingRecoveryAt(this.db, source, directory, after, held));
  }
  maintainRunRecovery(source, directory, producer, now = Date.now()) {
    if (this.transaction(false, () => recoveryMaintenanceDue(this.db, source, directory, producer, now)))
      this.transaction(true, () => recoveryMaintenance(this.db, source, directory, producer, now));
  }
  runRecoveryWork(job) {
    return this.transaction(false, () => recoveryWork(this.db, job));
  }
  saveRunRecoveryWork(job, work) {
    return this.transaction(true, () => saveRecoveryWork(this.db, job, work));
  }
  claimRunRecovery(source, root, requestId) {
    return this.transaction(true, () => claimRecovery(this.db, source, root, requestId));
  }
  runRecoveryAlive(job) {
    return this.transaction(false, () => recoveryAlive(this.db, job));
  }
  publishRunHistory(job, sessions, authorized = () => true) {
    return this.transaction(true, () => publishHistory(this.db, job, sessions, authorized));
  }
  finishRunRecovery(job, state) {
    return this.transaction(true, () => finishRecovery(this.db, job, state));
  }
  documentCaptures(r, cursor) {
    return this.transaction(false, () => captureIndex(this.db, this.readBinding, r, cursor));
  }
  documentComparison(r, before, after) {
    return this.transaction(false, () => captureComparison(this.db, this.readBinding, r, before, after));
  }
  search(options = {}) {
    return this.transaction(false, () => searchWindow(this.db, this.readBinding, options));
  }
  searchState(storeId, keys, relations = false) {
    return this.transaction(false, () => {
      const state = searchState(this.db, this.readBinding, storeId, keys);
      if (!relations)
        return state;
      const row = state.data[0];
      return { ...state, planRelations: row.exists && row.revision !== null ? relationsAt(this.db, this.readBinding, { source: row.source, plan: row.plan, revision: row.revision, cleanupRev: row.cleanup.revision }) : null };
    });
  }
  mentionCandidates(directory, alive) {
    return mentionCandidates(this.db, this.readBinding, directory, alive);
  }
  resumePlans(request, options = {}) {
    return this.transaction(false, () => resumeSelection(this.db, this.readBinding, request, options.now));
  }
  observeLoaded(source, installId, fingerprint) {
    this.transaction(true, () => {
      this.db.exec("CREATE TABLE IF NOT EXISTS loaded_activation(source TEXT PRIMARY KEY REFERENCES sources(id), install_id TEXT NOT NULL, fingerprint TEXT NOT NULL)");
      this.db.prepare("INSERT INTO loaded_activation VALUES(?,?,?) ON CONFLICT(source) DO UPDATE SET install_id=excluded.install_id,fingerprint=excluded.fingerprint").run(source, installId, fingerprint);
    });
  }
  loadedFingerprint(source, installId) {
    return this.transaction(false, () => {
      if (!this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='loaded_activation'").get())
        return null;
      const row = this.db.prepare("SELECT fingerprint FROM loaded_activation WHERE source=? AND install_id=?").get(source, installId);
      return row ? String(row.fingerprint) : null;
    });
  }
  bindReads(sourceId, verified) {
    const source = this.db.prepare("SELECT verified FROM sources WHERE id=?").get(sourceId);
    requireProgress(source, "binding");
    this.readBinding = { sourceId, verified: verified && Boolean(source.verified) };
  }
  matchesReadBinding(binding) {
    return matchesReadBinding(this.readBinding, binding);
  }
  verifiedReadSource() {
    return this.readBinding.verified ? this.readBinding.sourceId : null;
  }
  read(action) {
    this.db.exec("BEGIN");
    try {
      const value = action();
      this.db.exec("COMMIT");
      return value;
    } catch (error) {
      try {
        this.db.exec("ROLLBACK");
      } catch {}
      throw error;
    }
  }
  transaction(write, action) {
    return transaction(this.db, write, action);
  }
  registerSource(source) {
    this.transaction(true, () => {
      const old = this.db.prepare("SELECT * FROM sources WHERE id=?").get(source.id);
      if (old)
        requireProgress(old.config_root === source.configRoot && old.data_root === source.dataRoot && Boolean(old.verified) === source.verified, "binding");
      else
        this.db.prepare("INSERT INTO sources VALUES(?,?,?,?)").run(source.id, source.configRoot, source.dataRoot, Number(source.verified));
    });
  }
  setEnabled(enabled) {
    this.transaction(true, () => {
      this.db.prepare("UPDATE meta SET enabled=? WHERE singleton=1").run(Number(enabled));
    });
  }
  disableCaptureIfSupported() {
    this.transaction(true, () => {
      runStorageCompatibility(this.db);
      this.db.prepare("UPDATE meta SET enabled=0 WHERE singleton=1").run();
    });
  }
  installDelegationControl() {
    this.transaction(true, () => this.db.exec(`CREATE TABLE IF NOT EXISTS delegation_control(singleton INTEGER PRIMARY KEY CHECK(singleton=1), generation INTEGER NOT NULL);
      INSERT OR IGNORE INTO delegation_control VALUES(1,0);
      CREATE TRIGGER IF NOT EXISTS delegation_capture_epoch AFTER UPDATE OF enabled ON meta WHEN NEW.enabled != OLD.enabled
      BEGIN UPDATE delegation_control SET generation=generation+1 WHERE singleton=1; END;`));
  }
  delegationControl() {
    return delegationControl(this.db);
  }
  validateDeclaration(value, actor) {
    return validateDeclaration(this.db, this.readBinding, value, actor);
  }
  get(source, id) {
    return this.transaction(false, () => raw(this.db, source, id));
  }
  planRelations(r) {
    return planRelations(this.db, this.readBinding, r);
  }
  planGraph(r) {
    return planGraph(this.db, this.readBinding, r);
  }
  cleanup(action, value) {
    requireProgress(!this.readOnly, "storage");
    const request = parseCleanup(action, value);
    try {
      return mutateCleanup(this.db, this.file, action, request, (write, fn) => this.transaction(write, () => {
        const result = fn();
        if (write && action === "archive" && request.active === true)
          retireCleanupIntent(this.db, request.source, request.plan);
        return result;
      }));
    } catch (e) {
      throw storageError(e);
    }
  }
  mainSessionKind(source, session) {
    return mainSessionKind(this.db, source, session);
  }
  list(options) {
    return list(this.db, this.readBinding, options);
  }
  openSpecCandidates(r) {
    return openSpecCandidates(this.db, this.readBinding, r);
  }
  currentOpenSpecCandidates(candidates) {
    return currentOpenSpecCandidates(this.db, candidates);
  }
  detail(source, id, page = 0, relations = false) {
    return detailPage(this.db, this.readBinding, source, id, page, undefined, relations);
  }
  mentionDetail(source, id, page = 0) {
    return detailPage(this.db, this.readBinding, source, id, page, 1024 * 1024);
  }
  document(source, id, cursor, captureId) {
    return document(this.db, this.readBinding, source, id, cursor, captureId);
  }
  history(source, id, cursor, limit, scopeCounts, afterRevision) {
    return history(this.db, this.readBinding, source, id, cursor, limit, scopeCounts, afterRevision);
  }
  planActivity(source, plan, through) {
    return planActivity(this.db, this.readBinding, source, plan, through);
  }
  taskReportHistory(source, plan, item, revision, cursor) {
    return taskReportHistory(this.db, this.readBinding, source, plan, item, revision, cursor);
  }
  closedPlanInsights(source, plan, revision) {
    return closedPlanInsights(this.db, this.readBinding, source, plan, revision);
  }
  changeDigest(request) {
    return changeDigest(this.db, this.readBinding, request);
  }
  cancelPlan(value) {
    requireProgress(!this.readOnly, "storage");
    return cancelPlan(this.db, this.readBinding, value);
  }
  apply(value, actor, capture, child, binding) {
    return this.transaction(true, () => applyMutation(this.db, this.readBinding, value, actor, capture, child, binding, true));
  }
}

// plugin/document.ts
import { constants as constants2, realpathSync as realpathSync6, openSync as openSync5, closeSync as closeSync5, fstatSync as fstatSync3, lstatSync as lstatSync6, readSync as readSync2 } from "node:fs";
import path7 from "node:path";
async function captureDocument(reference, directory, authorize, previous) {
  if (process.platform === "win32")
    return captureWindowsDocument(reference, directory, authorize, previous);
  const requested = path7.resolve(directory, reference);
  const checkedAt = new Date().toISOString();
  const result = (state, canonicalPath) => ({ state, path: requested, checkedAt, ...canonicalPath ? { canonicalPath } : {} });
  if (process.platform !== "linux")
    return result("unavailable");
  let fd;
  try {
    await authorize(requested);
    const canonicalPath = realpathSync6(requested);
    await authorize(canonicalPath);
    if (previous?.canonicalPath && canonicalPath !== previous.canonicalPath)
      return result("moved", canonicalPath);
    if (isStoreFile(canonicalPath))
      return result("non-text", canonicalPath);
    fd = openSync5(canonicalPath, constants2.O_RDONLY | constants2.O_NOFOLLOW | constants2.O_NONBLOCK);
    let actual;
    try {
      actual = realpathSync6(`/proc/self/fd/${fd}`);
    } catch {
      return result("unavailable");
    }
    if (actual !== canonicalPath || realpathSync6(requested) !== canonicalPath)
      return result("changed-during-read");
    const before = fstatSync3(fd, { bigint: true });
    const current = lstatSync6(canonicalPath, { bigint: true });
    if (!before.isFile())
      return result("non-text", canonicalPath);
    if (before.dev !== current.dev || before.ino !== current.ino)
      return result("changed-during-read");
    if (before.size > BigInt(LIMITS.documentBytes))
      return result("oversized", canonicalPath);
    const bytes = Buffer.alloc(LIMITS.documentBytes + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const n = readSync2(fd, bytes, offset, bytes.length - offset, null);
      if (!n)
        break;
      offset += n;
    }
    if (offset > LIMITS.documentBytes)
      return result("oversized", canonicalPath);
    const after = fstatSync3(fd, { bigint: true });
    const still = lstatSync6(canonicalPath, { bigint: true });
    if (before.size !== after.size || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs || after.ino !== still.ino || after.dev !== still.dev || realpathSync6(requested) !== canonicalPath)
      return result("changed-during-read");
    let text;
    try {
      text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, offset));
    } catch {
      return result("non-text", canonicalPath);
    }
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text))
      return result("non-text", canonicalPath);
    return { ...result("captured", canonicalPath), text, hash: digest(bytes.subarray(0, offset)) };
  } catch (e) {
    const code = e.code;
    return result(code === "ENOENT" || code === "ENOTDIR" ? "missing" : code === "ELOOP" ? "changed-during-read" : "denied");
  } finally {
    if (fd !== undefined)
      closeSync5(fd);
  }
}
function sameFile(a, b) {
  return a.dev === b.dev && a.ino === b.ino;
}
function unchanged(a, b) {
  return sameFile(a, b) && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;
}
function ancestors(file) {
  const result = new Map;
  for (let p = path7.dirname(file);; p = path7.dirname(p)) {
    const stat = lstatSync6(p, { bigint: true });
    if (!stat.isDirectory() || stat.isSymbolicLink())
      throw new Error("unsupported-path");
    result.set(p, stat);
    if (path7.dirname(p) === p)
      break;
  }
  return result;
}
async function captureWindowsDocument(reference, directory, authorize, previous) {
  const requested = path7.resolve(directory, reference);
  const checkedAt = new Date().toISOString();
  const result = (state, canonicalPath) => ({ state, path: requested, checkedAt, ...canonicalPath ? { canonicalPath } : {} });
  let fd;
  try {
    await authorize(requested);
    const raw = path7.isAbsolute(reference) ? reference : directory + "\\" + reference;
    const canonicalPath = windowsPath(raw, true);
    await authorize(canonicalPath);
    if (previous?.canonicalPath && canonicalPath !== previous.canonicalPath)
      return result("moved", canonicalPath);
    if (isStoreFile(canonicalPath))
      return result("non-text", canonicalPath);
    const bound = lstatSync6(canonicalPath, { bigint: true });
    if (windowsPath(raw) !== canonicalPath)
      return result("changed-during-read");
    if (!bound.isFile() || bound.isSymbolicLink())
      return result("non-text", canonicalPath);
    const parents = ancestors(canonicalPath);
    if (bound.size > BigInt(LIMITS.documentBytes))
      return result("oversized", canonicalPath);
    fd = openSync5(canonicalPath, constants2.O_RDONLY);
    const before = fstatSync3(fd, { bigint: true });
    const current = lstatSync6(canonicalPath, { bigint: true });
    if (!before.isFile() || before.ino === 0n || !unchanged(bound, before) || !unchanged(before, current) || windowsPath(raw) !== canonicalPath)
      return result("changed-during-read");
    for (const [p, stat] of parents)
      if (!sameFile(stat, lstatSync6(p, { bigint: true })))
        return result("changed-during-read");
    const bytes = Buffer.alloc(LIMITS.documentBytes + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const n = readSync2(fd, bytes, offset, bytes.length - offset, null);
      if (!n)
        break;
      offset += n;
    }
    if (offset > LIMITS.documentBytes)
      return result("oversized", canonicalPath);
    const after = fstatSync3(fd, { bigint: true }), still = lstatSync6(canonicalPath, { bigint: true });
    if (!still.isFile() || still.isSymbolicLink() || !unchanged(before, after) || !unchanged(after, still) || windowsPath(raw) !== canonicalPath)
      return result("changed-during-read");
    for (const [p, stat] of parents)
      if (!sameFile(stat, lstatSync6(p, { bigint: true })))
        return result("changed-during-read");
    let text;
    try {
      text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, offset));
    } catch {
      return result("non-text", canonicalPath);
    }
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text))
      return result("non-text", canonicalPath);
    return { ...result("captured", canonicalPath), text, hash: digest(bytes.subarray(0, offset)) };
  } catch (e) {
    const code = e.code;
    return result(code === "ENOENT" || code === "ENOTDIR" ? "missing" : code === "ELOOP" || code === "symlink-escape" ? "changed-during-read" : "denied");
  } finally {
    if (fd !== undefined)
      closeSync5(fd);
  }
}
// plugin/status.ts
var ProgressStatus = define2({ id: "agent-progress-status", methods: { inspect: { input: { type: "object", additionalProperties: false }, output: { type: "object", additionalProperties: true } } }, events: {} });

// shared/activation.ts
function activationFingerprint(binding, plugin, guidance) {
  return digest(canonical({ binding, plugin: digest(plugin), guidance: digest(guidance) }));
}

// plugin/activation.ts
import path8 from "node:path";
import { createHash as createHash7 } from "node:crypto";

// plugin/guidance.ts
var REPORTING_SKILL = "agent-progress";
var COORDINATION_SKILL = "agent-progress-coordination";
var REPORT_CHECKLIST = `1. Start the mirror when a plan is ready for execution: op=start with its real tasks and prerequisites.
2. Declare or link sub-agent tasks before dispatch: op=delegate before a supported dispatch, or op=link for verified returned children.
3. Mark actual work start: op=change with status=working.
4. Finish, cancel or fail explicitly: op=finish with outcome=finished, cancelled or failed.`;
var PARALLEL_DELEGATION_HINT = "For parallel assignments, give each op=delegate a distinct label and disjoint tasks. Start your native subagent description with its exact [ap:LABEL] prefix (e.g. [ap:lint] Check lint); the label selects intent, not child identity. Do not mix labelled and unlabelled declarations. When labels are unsupported, do not strip the field and retry: explicitly link each verified returned child, or deliberately use the single unlabelled workflow.";
var START_EXAMPLE = `\`\`\`json
{"op":"start","plan":"synthetic-plan","title":"Synthetic report","oid":"start-1","rev":0,"items":[{"id":"task-1","title":"Prepare sample data","kind":"task","status":"working"},{"id":"task-2","title":"Summarize sample data","kind":"task","status":"pending","dependencies":["task-1"]}]}
\`\`\``;
var ACTIVATION_GUIDANCE = `# Agent progress (companion)
${REPORT_CHECKLIST}
Use agent_progress_report alongside your canonical planner. Load the ${REPORTING_SKILL} skill before your first report, and ${COORDINATION_SKILL} before delegating, staging, relating or reopening plans. Read an existing plan first; mirror only meaningful unreported canonical state, with stable IDs, a fresh oid and the expected rev.
If the work follows an OpenSpec change, build the plan from its tasks.md (a group per section, a task per checkbox) and pass that file as source.
At PLAN_READY handoff mirror the actionable structure, not completion. Review approval and owner approval are separate, existing gates. Tracker updates are not Agent Progress reports. A write is not readiness, dispatch is not work start and worker completion is not accepted handoff. Assigned children report only their verified tasks, after binding; restricted children stay restricted. Never manufacture a file, invent review work, infer progress or repeat what is already current.`;
var REPORT_DESCRIPTION = `${REPORT_CHECKLIST}
Mirrors your canonical planner; never replaces it. Every plan mutation needs a fresh oid and the expected rev; read the plan first, and again after compaction or conflict. Resend only identical input with the same oid. A new start needs plan, title, complete items and rev:0.
Valid start (replace synthetic values with the real plan; task-2 requires task-1):
${START_EXAMPLE}
Load the ${REPORTING_SKILL} skill before your first report. Load ${COORDINATION_SKILL} before delegate, link, stage, commit, relate, bind, handoff or reopen; if it is unavailable, do not guess at those.
If the work follows an OpenSpec change, build the items from its tasks.md and pass that file as source. Otherwise source is optional; never manufacture a file.
Report real changes in batches, not per turn. Tracker updates, file writes, dispatches and finished workers are not reports, readiness, work start or approval. Never invent review tasks or put secrets, prompts or tool output in a report.`;
var REPORTING = `${REPORT_CHECKLIST}

Agent Progress mirrors your canonical planner or task workflow; it never replaces it, and its documents stay authoritative.

## When to report
At a real start, change, delegation or finish, in batches; not on a timer, each turn or because guidance was repeated. Skip what is current. Tracker updates are not reports: mirror meaningful unreported state at PLAN_READY handoff (the structure, not completion), review approval, owner approval (separate, existing gates only) and actual work start. A file write is not readiness, a dispatch is not work start, and worker completion is not accepted handoff. Never invent review tasks.

## Calls
Every call needs \`op\`; every mutation a fresh \`oid\` and the expected \`rev\` (the last returned; read again after compaction or conflict). Reuse an \`oid\` only to resend identical input.
Start the complete structure once, with stable IDs and \`rev:0\`:
${START_EXAMPLE}
\`dependencies\` holds the tasks of this plan that must finish first; omit it when none are known, never infer it from order. Groups are not work.
Then send only what changed: \`{"op":"change","plan":"release","oid":"c-2","rev":4,"changes":[{"id":"task-1","status":"done"}]}\`. Statuses: pending, working, blocked, done, skipped.
Read with \`{"op":"read","plan":"release"}\`; add \`page:0\` for the items. \`finish\` as finished needs every actionable task done or skipped, and may carry the last \`changes\`.

## OpenSpec
When the work follows an OpenSpec change (\`openspec/changes/<name>/\`), build the plan from that change's \`tasks.md\`, not from a layout of your own: a group per section, a task per checkbox, same order and wording, ticked ones done. Pass that file as \`source\`: it links the plan to the change. Add real prerequisites; work it does not list becomes a task of its own. Keep ticking the file as OpenSpec asks. If the user asks for another layout, use it and still pass \`source\`. Without a change, plan as usual.

## Blocked work
Give \`status:"blocked"\` a \`blocker:{category,reason,nextAction}\`; categories: decision, dependency, review, external, other. A sub-agent that needs the person tells its parent, whose report reaches them.
If work moves back to the prerequisites of a task that is working, mark it blocked with category dependency, or pending if none of its own work was done; leave a task that is already blocked as it is. Before a handoff, and when a prerequisite finishes, read the plan: once every prerequisite the task still lists is done (skipped is not done), set it back to working or pending yourself.

## Refusals
\`busy\` proves neither success nor loss: read, then resend the identical input if it still applies. \`invalid\` carries a hint. If a plan you were reporting returns \`closed\` while in progress or on a reopen, or one you started returns \`not-found\`, the user may have cancelled, archived or deleted it. Stop reporting to it; do not retry, reopen or recreate it unless the user specifically asks.

## Assigned to you by another session
Report only your assigned tasks, once bound; never siblings, structure or the plan's end. If the tool is hidden from you, tell your parent instead.

Never put secrets, prompts or tool output in a title, reason or summary. Load ${COORDINATION_SKILL} before delegating, staging a large plan, relating plans, a handoff claim or reopening.`;
var COORDINATION = `Load ${REPORTING_SKILL} first; these are the rarer operations. If an operation is unsupported by the installed tool, stop and say so: never strip the unsupported field and retry as if it were the same.

## Delegating
Read the plan, then declare before the dispatch: \`{"op":"delegate","plan":"release","oid":"declare-lint","rev":3,"label":"lint","assign":["check-lint"]}\` (at most 50 task IDs). Put the plan and task IDs and the reporting expectation in the assignment; IDs alone grant no authority.
- Without \`label\` one intent waits per coordinator, and the first admitted \`subagent\` dispatch takes it.
- ${PARALLEL_DELEGATION_HINT} The prefix is case-sensitive, opens the description and is followed by a space.
- Overlapping tasks or a repeated label conflict without replacing the earlier declaration. An empty \`assign\` cancels that label, or the unlabelled one; cancel labelled ones before switching.
- A declaration is not a dispatch, an assignment or progress. It survives a restart; an identical retry never arms it again; an unconfirmed dispatch uses it up.
- Binding needs the verified direct child, in this source, with complete ancestry; \`task\` aliases, prompts and result text prove nothing. After a refusal, read before declaring again, or link the child the dispatch returned: \`{"op":"link","plan":"release","oid":"link-1","rev":4,"child":"SESSION","assign":["check-lint"]}\`.
- A linked child may report from another folder, worktree or project once the host verifies it. A restricted child stays restricted: relay for it with \`attributed\` set to its session, which names you as the reporter. A child that has only one turn may never report; do not resume it for that or backfill.

## A child's final claim
\`{"op":"handoff","oid":"claim-1","summary":"One safe line","outcome":"done"}\`: outcome done, partial or blocked; summary at most 200 characters, no line breaks; no plan, rev or child. \`taskUpdate:{plan,rev,changes}\` also sets the claimant's own assigned tasks, together or not at all. One claim per run; optional; never for another session. The outcome sets no task status and is not acceptance.

## Changing the structure
\`revise\` replaces \`items\`: keep IDs, and include every dependency still needed, since an omitted one is dropped. Statuses stay unless given; set a group's status here.
Large plans: \`stage\` with \`upload\`, \`chunk\` and \`items\` (at most 50 items and 16 KiB each, 32 chunks, 1,000 items), then \`commit\` with \`upload\`, \`chunks\`, \`title\` and \`rev\`. Nothing shows before the commit. Never cut a plan short to fit.
\`bind\` sets or moves the plan's \`source\`; \`confirm:true\` only when its checklist is mirrored. Reading it needs the user's permission; a refusal there still saves the task changes.

## Finishing and reopening
\`finish\` may carry \`changes\` for existing tasks: both are saved, or neither. Cancelled and failed keep unfinished statuses. Only the coordinator finishes.
A closed plan continues with \`revise\` or \`commit\` and \`reopen:true\`, when that is really wanted. A reopen refused with \`conflict\` or \`stage-incomplete\` is recoverable: read the plan and retry at its current revision. If every chunk already staged is valid for the current revision and intended layout, stage only the missing chunks under that same upload ID; otherwise stage the whole intended set under a fresh upload ID, because chunks stay pinned to the revision they were staged at. Keep \`reopen=true\` on every stage and the commit.

## Relating plans
Only the coordinator relates, within one verified source. Read both plans first and use exact IDs and current revisions, never a title. After a conflict read again; if identity is uncertain, stop and tell the coordinator.
- A task needs one in another plan: \`{"op":"relate","plan":"delivery","oid":"wire-api","rev":4,"item":"ship","action":"set","relation":{"kind":"requires","plan":"api","item":"verify","targetRev":7}}\`. \`targetRev:0\` only for a task that does not exist yet. Never put another plan's task in \`dependencies\`.
- A plan of its own stands for one of your tasks, owned by you or a verified descendant: \`{"op":"relate","plan":"release","oid":"show-checks","rev":2,"item":"checks","action":"set","relation":{"kind":"child-plan","plan":"verification","targetRev":3}}\`. One level, one child per task; it changes no status.
- A task was discovered while doing another in the same plan (record the new task first): \`{"op":"relate","plan":"release","rev":4,"oid":"record-origin","item":"migration","action":"set","relation":{"kind":"discovered-from","plan":"release","item":"installer"}}\`.
To remove one, send the same endpoints with \`action:"remove"\`, no \`targetRev\` and a fresh \`oid\` and \`rev\`. A relation starts no work and gives no right to write the other plan.

## Blocker details
\`blocker\` replaces all details: a part left out becomes unknown, \`null\` clears them without unblocking. Each text is at most 512 characters. Only a task that stays blocked keeps details you omit; to change them alone, repeat \`status:"blocked"\`. Leaving blocked, or closing, clears them. Groups take none.`;
var SKILL_FILE = `# Agent progress

${REPORTING}

# Agent progress: coordination

${COORDINATION}
`;

// plugin/activation.ts
var REPORT_TOOL = "agent_progress_report";
var PLAN_OBSERVATION = "A possible plan document was written or revised, possibly by a delegated child.";
var DISPATCH_OBSERVATION = "A dispatch ran.";
var DISPATCH_HINT = `If you coordinate planned or multi-step work and no Agent Progress plan mirrors it yet, start one now (op=start) with the complete real task structure before further dispatches; if it follows an OpenSpec change, take that structure from its tasks.md and pass the file as source. For planned work, declare op=delegate with assigned task IDs before the next dispatch so a permitted, verified assigned sub-agent can report its own tasks. ${PARALLEL_DELEGATION_HINT} Do not repeat reports or declarations that are already current.`;
var TRACKER_OBSERVATION = "A tracker update was observed.";
var HINT_CONDITION = "If this is tracked plan work and its canonical state is unreported, report only meaningful work you own or are authorized to coordinate; otherwise continue your workflow. This hint grants no assignment or authority and implies no work start, review, approval or completion.";
var ACTIVATION_HINT = `${PLAN_OBSERVATION} ${HINT_CONDITION}`;
var PLAN = 1;
var DISPATCH = 2;
var TRACKER = 4;
var NOTE_TOOLS = ["write", "edit", "subagent", "linear_save_issue", "linear_save_comment"];
function noteText(reasons) {
  return reasons & PLAN ? "Agent Progress note (agent_progress_report): If this canonical plan is ready and not mirrored, start its real tasks and prerequisites with op=start (for an OpenSpec change, from its tasks.md, passed as source); otherwise mirror only meaningful unreported state you own. This observation is not readiness, approval or a report." : reasons & DISPATCH ? "Agent Progress note (agent_progress_report): If you coordinate planned work without a mirror, start one with op=start; declare op=delegate before the next dispatch, or op=link for verified returned children. Already-current state needs no report; dispatch is not work start or assignment." : "Agent Progress note (agent_progress_report): If this is tracked plan work with meaningful unreported canonical state, mirror only work you own or are authorized to coordinate. A tracker update is not a progress report or evidence of work start, approval or completion.";
}
function appended(content, text) {
  if (typeof content === "string")
    return `${content}

${text}`;
  if (Array.isArray(content) && content.every((part) => record4(part) && (part.type === "text" && typeof part.text === "string" || part.type === "file" && typeof part.uri === "string" && typeof part.mime === "string"))) {
    return [...content, { type: "text", text }];
  }
}
function notedResult(result, text) {
  const content = appended(result.content, text);
  if (content !== undefined)
    return { ...result, content };
}
function hintText(reasons) {
  return [reasons & PLAN ? PLAN_OBSERVATION : "", reasons & DISPATCH ? `${DISPATCH_OBSERVATION} ${DISPATCH_HINT}` : "", reasons & TRACKER ? TRACKER_OBSERVATION : "", HINT_CONDITION].filter(Boolean).join(" ");
}
var CODE_MODE_TOOL = "execute";
var restored = Symbol.for("openchamber-agent-progress.note.v1");
function digest2(value) {
  const text = JSON.stringify(value, function(name, current) {
    const original = this?.[name];
    if (original instanceof ArrayBuffer)
      return { bytes: createHash7("sha256").update(new Uint8Array(original)).digest("hex") };
    if (ArrayBuffer.isView(original))
      return { bytes: createHash7("sha256").update(new Uint8Array(original.buffer, original.byteOffset, original.byteLength)).digest("hex") };
    return current;
  });
  return createHash7("sha256").update(text ?? "").digest("hex").slice(0, 32);
}
function carrierAt(messages, index, positional = false, keyed = true) {
  if (!Array.isArray(messages))
    return;
  const message = messages[index];
  if (!record4(message) || !Array.isArray(message.content))
    return;
  const copy = (content) => {
    const value = Object.assign(Object.create(Object.getPrototypeOf(message)), message, { content });
    Object.defineProperty(value, restored, { value: message });
    return value;
  };
  try {
    if (message.role === "user") {
      const id = !positional && boundedID(message.id) ? message.id : undefined;
      return { index, id, key: !keyed ? "" : id !== undefined ? `user:${id}` : `user:${index}:${digest2(message.content)}`, apply: (text) => copy([...message.content, { type: "text", text }]) };
    }
    if (message.role !== "tool")
      return;
    const at = message.content.findLastIndex((part) => record4(part) && part.type === "tool-result");
    const part = message.content[at], output = part?.result;
    if (part?.name === CODE_MODE_TOOL || typeof part?.id !== "string" || !record4(output) || !(output.type === "text" ? typeof output.value === "string" : output.type === "content" && Array.isArray(output.value)))
      return;
    if (appended(output.value, "") === undefined)
      return;
    return { index, key: keyed ? `tool:${index}:${part.id}:${digest2(output)}` : "", apply: (text) => copy(message.content.map((entry, i) => i === at ? { ...part, result: { ...output, value: appended(output.value, text) } } : entry)) };
  } catch {}
}
function restoreNotes(messages) {
  if (!Array.isArray(messages))
    return;
  for (let i = 0;i < messages.length; i++)
    if (record4(messages[i]) && Object.prototype.hasOwnProperty.call(messages[i], restored))
      messages[i] = messages[i][restored];
}
var CLEARED_REFUSAL = "Agent Progress note (delegation): the earlier delegation refusal no longer applies; read the current plan before you declare or link.";
var CLEARED_ASSIGNMENT = "Agent Progress note: the earlier assignment note is no longer current.";
var NOTE_SEPARATOR = `

`;
var MAX_NOTE_SESSIONS = 512;
var MAX_NOTE_CARRIERS = 256;
var MAX_NOTE_BYTES = 128 * 1024;
var MAX_PROCESS_NOTE_BYTES = 16 * 1024 * 1024;
function withoutChildCapsules(text, spans, replacement) {
  const kept = [];
  let from = 0;
  for (const span of spans) {
    const end = span.start - NOTE_SEPARATOR.length;
    if (end > from)
      kept.push(text.slice(from, end));
    if (span === replacement)
      kept.push(CLEARED_ASSIGNMENT);
    from = span.end + NOTE_SEPARATOR.length;
  }
  if (from < text.length)
    kept.push(text.slice(from));
  return kept.join(NOTE_SEPARATOR);
}
var REFUSAL_HEADER = "## Delegation not applied";
var DELIVERED = Symbol.for("openchamber-agent-progress.delivered-notes.v1");
function deliveredNotes() {
  const process2 = globalThis;
  return process2[DELIVERED] ??= { sessions: new Map, capsules: 0 };
}
var record4 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var boundedID = (value) => typeof value === "string" && value.length > 0 && value.length <= 512;
var uuid = (value) => typeof value === "string" && /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value);
var iso = (value) => typeof value === "string" && /^\d{4}-\d\d-\d\dT/.test(value) && Number.isFinite(Date.parse(value));
var strings = (value, fields) => fields.every((field) => typeof value[field] === "string");
var nullable = (value, fields, valid) => fields.every((field) => value[field] === undefined || value[field] === null || valid(value[field]));
function failureMarker(value) {
  return record4(value) && ["error", "isError", "partial"].some((field) => Object.hasOwn(value, field) && value[field] !== false && value[field] !== undefined && value[field] !== null);
}
function proxyReason(event) {
  if (event.status !== "completed" || !record4(event.input) || !record4(event.result) || !record4(event.result.output))
    return 0;
  const output = event.result.output;
  if ([event, event.result, event.result.metadata, output].some(failureMarker))
    return 0;
  if (event.tool === "subagent") {
    const input = event.input;
    return strings(input, ["agent", "description", "prompt"]) && (input.sessionID === undefined || boundedID(input.sessionID)) && (input.model === undefined || typeof input.model === "string") && (input.background === undefined || typeof input.background === "boolean") && boundedID(output.sessionID) && (output.status === "running" || output.status === "completed") && typeof output.output === "string" ? DISPATCH : 0;
  }
  if (event.tool === "linear_save_issue") {
    return strings(output, ["id", "uuid", "title", "status", "statusType", "createdAt", "updatedAt", "team", "teamId", "url", "gitBranchName", "createdBy", "createdById"]) && /^[A-Z][A-Z0-9]*-\d+$/.test(output.id) && uuid(output.uuid) && iso(output.createdAt) && iso(output.updatedAt) && ["unstarted", "started", "completed", "canceled"].includes(output.statusType) && record4(output.priority) && Number.isInteger(output.priority.value) && output.priority.value >= 0 && output.priority.value <= 4 && typeof output.priority.name === "string" && Array.isArray(output.labels) && nullable(output, ["completedAt", "canceledAt", "archivedAt", "startedAt"], iso) && nullable(output, ["dueDate", "slaStartedAt", "slaMediumRiskAt", "slaHighRiskAt", "slaBreachesAt"], (v) => typeof v === "string") && nullable(output, ["assignee", "assigneeId", "project", "projectId", "parent"], (v) => typeof v === "string" || record4(v)) ? TRACKER : 0;
  }
  if (event.tool === "linear_save_comment") {
    return uuid(output.id) && strings(output, ["body", "createdAt", "updatedAt"]) && iso(output.createdAt) && iso(output.updatedAt) && Array.isArray(output.attachments) && record4(output.author) && strings(output.author, ["id", "name"]) && nullable(output, ["parentId"], uuid) && nullable(output, ["resolvedAt", "quotedText"], (v) => typeof v === "string") && nullable(output, ["onBehalfOf"], record4) ? TRACKER : 0;
  }
  return 0;
}
function possiblePath(value) {
  if (typeof value !== "string" || !value || value.length > 4096 || /[\x00-\x1f\x7f]/.test(value))
    return false;
  const name = path8.basename(value).toLowerCase();
  if (!/\.(md|markdown)$/.test(name) || /^(readme|todo)\.(md|markdown)$/.test(name))
    return false;
  return shapedPath(path8.normalize(value).split(path8.sep));
}
function shapedPath(parts) {
  const spec = parts.lastIndexOf("openspec");
  if (spec !== -1 && parts[spec + 1] === "changes") {
    return parts.length === spec + 4 && parts[spec + 2] !== "archive" && /^(tasks|proposal)\.md$/i.test(parts.at(-1));
  }
  return /^plan\.(md|markdown)$/i.test(parts.at(-1)) || parts.slice(0, -1).some((part) => part === "plans" || part === ".plans");
}
function planPath(value, directory) {
  const relative = path8.relative(directory, path8.resolve(directory, value));
  if (!relative || relative === ".." || relative.startsWith(`..${path8.sep}`) || path8.isAbsolute(relative))
    return false;
  const parts = relative.split(path8.sep);
  return shapedPath(parts);
}
function successfulPath(event) {
  if (event.tool !== "write" && event.tool !== "edit")
    return;
  if (event.status !== "completed" || !record4(event.input) || !possiblePath(event.input.path))
    return;
  const result = event.result;
  const output = result.output;
  if ([event, result, result.metadata, output].some(failureMarker))
    return;
  if (typeof output === "string")
    return successLine(event.tool, output, event.input.path, result.metadata) ? event.input.path : undefined;
  if (!record4(output))
    return;
  if (event.tool === "write") {
    if (output.operation === "write" && typeof output.existed === "boolean" && typeof output.target === "string" && typeof output.resource === "string")
      return event.input.path;
  } else if (Number.isSafeInteger(output.replacements) && output.replacements > 0 && Array.isArray(output.files) && output.files.length === 1 && typeof output.files[0]?.file === "string")
    return event.input.path;
}
function successLine(tool, line, requested, metadata) {
  if (line.length > 8192)
    return false;
  let file = /^(?:Created|Wrote) file successfully: ([^\x00-\x1f\x7f]+)$/.exec(line)?.[1];
  if (tool === "edit") {
    const files = record4(metadata) ? metadata.files : undefined;
    file = Array.isArray(files) && files.length === 1 && typeof files[0]?.file === "string" ? files[0].file : undefined;
    const start = `Edited ${file} (`;
    if (!line.startsWith(start) || !/^(?:1 replacement|(?:[2-9]|[1-9]\d+) replacements)\)$/.test(line.slice(start.length)))
      return false;
  }
  return file !== undefined && path8.basename(file) === path8.basename(requested);
}
var REFUSAL_REASONS = {
  "relevant-change": "the declared tasks changed",
  conflict: "the plan changed and retained history could not prove those changes irrelevant to the declared tasks",
  "structural-change": "the plan structure changed",
  closed: "the plan was closed or archived",
  assignment: "the tasks or native child no longer met assignment requirements",
  "source-unverified": "the source could not be verified",
  unverified: "the dispatch or child identity could not be verified",
  binding: "the dispatch or child identity could not be verified",
  "dispatch-unconfirmed": "the reserved dispatch did not return a verified child",
  "incomplete-proof": "the retained proof was incomplete",
  "missing-proof": "required retained proof was missing",
  budget: "the proof exceeded its bounded lookup budget",
  disabled: "capture was disabled or its generation changed",
  "capture-disabled": "capture was disabled or its generation changed",
  "not-found": "the plan or required evidence was unavailable"
};
function delegationRefusalText(selection) {
  if (!selection.refusals.length)
    return "";
  const header = "## Delegation not applied";
  const recovery = "Read current state. To recover, re-declare at the current revision before a new dispatch (include [ap:LABEL] in the native description for a labelled declaration), or explicitly link the verified returned child session to its tasks. A refusal grants no assignment and changes no task status.";
  const lines = [];
  let omitted = !selection.complete;
  for (const refusal of selection.refusals.slice(0, 3)) {
    const d = refusal.declaration;
    let tasks = d.taskIds.slice();
    const prefix = `- Plan ${JSON.stringify(refusal.plan)}, declaration ${JSON.stringify(d.oid)}${refusal.label === undefined ? "" : ` (label ${JSON.stringify(refusal.label)})`} at revision ${d.declaredRevision}`;
    let line = "";
    do {
      line = `${prefix}; tasks ${JSON.stringify(tasks)}${tasks.length < d.taskIds.length ? " (additional task IDs omitted)" : ""}: not applied because ${REFUSAL_REASONS[refusal.reason] ?? "binding could not be safely verified"}.`;
      if (Buffer.byteLength([header, ...lines, line, recovery, "Additional refusal evidence may be unavailable or omitted."].join(`
`)) <= 4096)
        break;
      tasks = tasks.slice(0, -1);
    } while (tasks.length);
    if (!tasks.length) {
      omitted = true;
      break;
    }
    lines.push(line);
  }
  omitted ||= lines.length < selection.refusals.length;
  return [header, ...lines, recovery, ...omitted ? ["Additional refusal evidence may be unavailable or omitted."] : []].join(`
`);
}
function resumeText(selection, assignedOnly = false) {
  let candidates = selection.candidates.slice(0, 3);
  let omitted = selection.omitted || selection.candidates.length > 3;
  while (candidates.length) {
    const unconfirmed = selection.incomplete || omitted || candidates.length !== 1;
    const text = [
      assignedOnly ? "## Assigned task reporting — current recorded scope" : unconfirmed ? "## Progress resume — unconfirmed candidates" : "## Progress resume — recorded pointer",
      "Read current state before any mutation, including after a conflict. This selects no action and grants no new permission.",
      ...assignedOnly ? ["Report actual working changes; report blocked with a safe reason and next action when known; report done only for your assigned work. Use fresh operation IDs and the revision from a fresh read. Never alter structure, siblings or plan lifecycle. An optional handoff taskUpdate explicitly commits final statuses with the claim; outcome alone changes no tasks. Repeated guidance needs no report."] : [],
      ...unconfirmed ? ["Read and confirm a target before reporting."] : [],
      ...selection.incomplete || omitted ? ["Additional eligible candidates may exist; discovery or output is incomplete."] : [],
      "Progress source IDs below are namespace metadata, not the tool’s document-path source argument.",
      ...candidates.map((p) => `- source ${p.sourceId}; plan ${p.plan}; title ${JSON.stringify(p.title)}; last-known revision ${p.revision}. Read: agent_progress_report ${JSON.stringify({ op: "read", plan: p.plan })}` + (p.scope === "assigned" ? `
  Assigned-only scope: ${JSON.stringify(p.itemIds)}. Contribute only these assigned item IDs; no broader scope is implied.` : ""))
    ].join(`
`);
    if (Buffer.byteLength(text, "utf8") <= 4096)
      return text;
    candidates = candidates.slice(0, -1);
    omitted = true;
  }
  return "";
}
async function registerActivation(ctx, source, enabled, recovery, onContext) {
  const pending = new Map;
  const recent = new Set;
  const eligibility = new Map;
  const noted = new Set;
  const delivered = recovery ? deliveredNotes() : { sessions: new Map, capsules: 0 };
  const memories = delivered.sessions;
  const owned = Symbol.for("openchamber-agent-progress.section.v1");
  function section() {
    const part = { type: "text", text: ACTIVATION_GUIDANCE };
    Object.defineProperty(part, owned, { value: true });
    return part;
  }
  const registrations = [];
  let disposed = false;
  let disableEpoch = 0;
  const compactions = new Map;
  const replay = new Set;
  let eventFloor = Date.now();
  let binding = JSON.stringify([source.id, source.verified, recovery?.storeId]);
  let recoveryAvailable = false, lookupBusy = false;
  let stopRecovery;
  let held;
  function retireRecovery() {
    eventFloor = Math.max(eventFloor, Date.now());
    for (const attempt of compactions.values())
      eventFloor = Math.max(eventFloor, attempt.fence);
    compactions.clear();
    held?.abort();
  }
  const owner = () => JSON.stringify([recovery?.storeId, source.id]);
  function forgetNotes(of) {
    for (const [sessionKey, memory] of memories)
      if (memory.owner === of)
        memories.delete(sessionKey);
  }
  function control() {
    const current = JSON.stringify([source.id, source.verified, recovery?.storeId]);
    if (current !== binding) {
      const [id, , storeId] = JSON.parse(binding);
      forgetNotes(JSON.stringify([storeId, id]));
      binding = current;
      retireRecovery();
      pending.clear();
      eligibility.clear();
      noted.clear();
      disableEpoch++;
    }
    let on;
    try {
      on = enabled();
    } catch {}
    if (on === true)
      return true;
    if (on === false)
      forgetNotes(owner());
    pending.clear();
    eligibility.clear();
    noted.clear();
    retireRecovery();
    disableEpoch++;
    return false;
  }
  function remember(set, key, cap) {
    set.add(key);
    if (set.size > cap)
      set.delete(set.values().next().value);
  }
  function flag(recipient, reason) {
    pending.set(recipient, (pending.get(recipient) ?? 0) | reason | reason << 3);
    if (pending.size > 128)
      pending.delete(pending.keys().next().value);
  }
  const key = (sessionID) => JSON.stringify([source.id, sessionID]);
  const notesKey = (sessionID) => JSON.stringify([recovery?.storeId, source.id, sessionID]);
  function retain(sessionKey, attempt, created) {
    compactions.delete(sessionKey);
    compactions.set(sessionKey, attempt);
    if (compactions.size > 128) {
      const oldest = compactions.keys().next().value;
      eventFloor = Math.max(eventFloor, created, compactions.get(oldest).fence);
      compactions.delete(oldest);
    }
  }
  function clearWindow(attempt) {
    delete attempt.start;
    delete attempt.firstHook;
    delete attempt.lastHook;
    delete attempt.ambiguous;
  }
  async function session(sessionID) {
    const value = await ctx.session.get({ sessionID });
    return value.id === sessionID && path8.isAbsolute(value.location.directory) ? value : undefined;
  }
  async function projectDirectories(projectID) {
    let timer;
    try {
      const list = await Promise.race([ctx.worktree.list({ projectID }), new Promise((resolve) => {
        timer = setTimeout(() => resolve(undefined), 1000);
      })]);
      return Array.isArray(list) && list.every((entry) => record4(entry) && typeof entry.directory === "string" && path8.isAbsolute(entry.directory)) ? list.map((entry) => path8.resolve(entry.directory)) : [];
    } catch {
      return [];
    } finally {
      if (timer !== undefined)
        clearTimeout(timer);
    }
  }
  async function dispose() {
    disposed = true;
    pending.clear();
    recent.clear();
    eligibility.clear();
    noted.clear();
    retireRecovery();
    replay.clear();
    await stopRecovery?.();
    for (const registration of registrations.splice(0)) {
      try {
        await registration.dispose();
      } catch {}
    }
  }
  try {
    registrations.push(await ctx.tool.hook("execute.after", async (event) => {
      try {
        if (disposed || !source.verified)
          return;
        const candidate = successfulPath(event);
        const proxy = proxyReason(event);
        if (!candidate && !proxy || !boundedID(event.sessionID) || !boundedID(event.messageID) || !boundedID(event.id))
          return;
        const call = JSON.stringify([source.id, event.sessionID, event.messageID, event.id]);
        if (recent.has(call) || !control())
          return;
        const epoch = disableEpoch;
        const caller = await session(event.sessionID);
        if (disposed || epoch !== disableEpoch || !control() || !caller || recent.has(call))
          return;
        let directories;
        const listedDirectories = async () => directories ??= boundedID(caller.projectID) ? await projectDirectories(caller.projectID) : [];
        if (candidate && !planPath(candidate, caller.location.directory) && !(await listedDirectories()).some((directory) => planPath(path8.resolve(caller.location.directory, candidate), directory)))
          return;
        let parentID;
        if (candidate && boundedID(caller.parentID) && caller.parentID !== caller.id) {
          try {
            const parent = await session(caller.parentID);
            if (parent && boundedID(caller.projectID) && parent.projectID === caller.projectID && (path8.resolve(parent.location.directory) === path8.resolve(caller.location.directory) || (await listedDirectories()).includes(path8.resolve(parent.location.directory))) && parent.parentID !== parent.id && parent.parentID !== caller.id)
              parentID = parent.id;
          } catch {}
        }
        if (disposed || epoch !== disableEpoch || !control() || recent.has(call))
          return;
        remember(recent, call, 256);
        flag(key(event.sessionID), candidate ? PLAN : proxy);
        if (parentID)
          flag(key(parentID), PLAN);
        const sessionKey = key(event.sessionID), step = JSON.stringify([source.id, event.sessionID, event.messageID]);
        if (event.status === "completed" && eligibility.get(sessionKey)?.has(event.tool) && !noted.has(step)) {
          const replacement = notedResult(event.result, noteText((pending.get(sessionKey) ?? 0) >> 3));
          if (replacement) {
            event.result = replacement;
            remember(noted, step, 256);
            pending.set(sessionKey, (pending.get(sessionKey) ?? 0) & 7);
          }
        }
      } catch {}
    }));
    const placeNotes = (messages, notes) => {
      const ids = new Map, placed = new Map;
      if (Array.isArray(messages))
        messages.forEach((message, i) => {
          if (record4(message) && message.role === "user" && boundedID(message.id) && !ids.has(message.id))
            ids.set(message.id, i);
        });
      for (const note of notes.values()) {
        const at = note.id === undefined ? note.index : Array.isArray(messages) && record4(messages[note.index]) && messages[note.index].id === note.id ? note.index : ids.get(note.id) ?? -1;
        const found = carrierAt(messages, at);
        if (found?.key === note.key)
          placed.set(note.key, found);
      }
      return placed;
    };
    const applyNotes = (messages, placed, notes) => {
      for (const [noteKey, carrier] of placed)
        messages[carrier.index] = carrier.apply(notes.get(noteKey).text);
    };
    const context = async (event) => {
      const removeSection = () => {
        for (let i = event.system.length - 1;i >= 0; i--)
          if (Object.prototype.hasOwnProperty.call(event.system[i], owned))
            event.system.splice(i, 1);
      };
      const removeOwned = () => {
        removeSection();
        restoreNotes(event.messages);
      };
      const onlyDelivered = () => {
        removeOwned();
        const memory = memories.get(notesKey(event.sessionID));
        if (!memory)
          return;
        memories.delete(notesKey(event.sessionID));
        memories.set(notesKey(event.sessionID), memory);
        applyNotes(event.messages, placeNotes(event.messages, memory.notes), memory.notes);
      };
      try {
        restoreNotes(event.messages);
        for (let i = 0;i < event.system.length; i++)
          if (Object.prototype.hasOwnProperty.call(event.system[i], owned))
            event.system[i] = section();
        if (disposed) {
          removeOwned();
          return;
        }
        if (!boundedID(event.sessionID))
          return;
        const sessionKey = key(event.sessionID);
        const effective = new Set;
        eligibility.set(sessionKey, effective);
        if (eligibility.size > 128)
          eligibility.delete(eligibility.keys().next().value);
        const active = control();
        const attempt = compactions.get(sessionKey) ?? { seq: 0, fence: eventFloor, pending: false };
        const armed = attempt?.pending === true;
        attempt.pending = false;
        clearWindow(attempt);
        attempt.fence = Math.max(attempt.fence, Date.now());
        if (recovery && active)
          retain(sessionKey, attempt, attempt.fence);
        if (!source.verified || !active) {
          pending.delete(sessionKey);
          removeOwned();
          return;
        }
        if (!Object.prototype.hasOwnProperty.call(event.tools, REPORT_TOOL)) {
          pending.delete(sessionKey);
          onlyDelivered();
          return;
        }
        const epoch = disableEpoch;
        let caller;
        try {
          caller = await session(event.sessionID);
        } catch {}
        if (disposed || epoch !== disableEpoch) {
          removeOwned();
          return;
        }
        if (!control() || !source.verified) {
          pending.delete(sessionKey);
          removeOwned();
          return;
        }
        if (!caller) {
          pending.delete(sessionKey);
          onlyDelivered();
          return;
        }
        let capsule = "";
        let childCapsule = false, clearChildCapsules = false;
        const carried = Array.isArray(event.messages) && carrierAt(event.messages, event.messages.length - 1, false, false) !== undefined;
        const rearm = () => {
          if (armed && compactions.get(sessionKey) === attempt)
            attempt.pending = true;
        };
        if (!carried)
          rearm();
        const assignedOnly = !armed && !!caller.parentID;
        if (carried && (armed && recoveryAvailable || assignedOnly) && recovery && !lookupBusy && compactions.get(sessionKey) === attempt) {
          const controller = new AbortController;
          held = controller;
          const now = recovery.now ?? (() => performance.now());
          const deadline = now() + 1000;
          const alive = () => !controller.signal.aborted && !disposed && (assignedOnly || recoveryAvailable) && control() && epoch === disableEpoch && source.verified && compactions.get(sessionKey) === attempt && now() < deadline;
          let timer;
          lookupBusy = true;
          const lookup = (async () => {
            try {
              if (!alive())
                return null;
              const identity = await recovery.identity(event.sessionID, alive, controller.signal);
              return alive() ? identity : null;
            } catch {
              return null;
            } finally {
              lookupBusy = false;
              if (held === controller)
                held = undefined;
            }
          })();
          try {
            const identity = await Promise.race([lookup, new Promise((resolve) => {
              timer = setTimeout(() => {
                controller.abort();
                resolve(null);
              }, 1000);
            })]);
            if (identity && alive() && Object.prototype.hasOwnProperty.call(event.tools, REPORT_TOOL) && identity.sourceId === source.id && identity.sessionId === event.sessionID) {
              const selection = recovery.read({ storeId: recovery.storeId, sourceId: identity.sourceId, sessionId: identity.sessionId, parentId: identity.parentId, ancestry: identity.ancestry });
              if (selection && selection.storeId === recovery.storeId && selection.sourceId === source.id && selection.sessionId === event.sessionID) {
                childCapsule = identity.parentId !== null;
                clearChildCapsules = childCapsule && identity.parentId === caller.parentID && identity.ancestry !== null && !selection.incomplete && !selection.omitted && selection.candidates.length === 0;
                capsule = resumeText(assignedOnly ? { ...selection, candidates: selection.candidates.filter((p) => p.scope === "assigned") } : selection, assignedOnly);
              }
            }
          } catch {} finally {
            if (timer !== undefined)
              clearTimeout(timer);
            controller.abort();
          }
        }
        if (disposed || !control() || epoch !== disableEpoch || !source.verified || !Object.prototype.hasOwnProperty.call(event.tools, REPORT_TOOL)) {
          removeOwned();
          return;
        }
        let refusal = "", refusalRead = "failed";
        try {
          const selection = carried ? recovery?.refusals?.(event.sessionID) : undefined;
          if (selection?.sourceId === source.id && selection.sessionId === event.sessionID) {
            refusal = delegationRefusalText(selection);
            refusalRead = refusal ? "read" : selection.complete ? "cleared" : "failed";
          }
        } catch {
          refusal = "";
          refusalRead = "failed";
        }
        if (disposed || !control() || epoch !== disableEpoch || !source.verified || !Object.prototype.hasOwnProperty.call(event.tools, REPORT_TOOL)) {
          removeOwned();
          return;
        }
        if (eligibility.get(sessionKey) === effective)
          for (const tool of NOTE_TOOLS) {
            if (Object.prototype.hasOwnProperty.call(event.tools, tool))
              effective.add(tool);
          }
        const existing = event.system.findIndex((part) => Object.prototype.hasOwnProperty.call(part, owned));
        if (existing !== -1)
          event.system[existing] = section();
        else
          event.system.push(section());
        const hint = (pending.get(sessionKey) ?? 0) & 7;
        const messages = event.messages;
        restoreNotes(messages);
        const current = memories.get(notesKey(event.sessionID));
        const notes = new Map(current?.notes);
        let { capsule: lastCapsule, refusal: lastRefusal, real: lastReal, cleared: lastCleared } = current ?? {};
        const placed = placeNotes(messages, notes);
        let latest = Array.isArray(messages) ? carrierAt(messages, messages.length - 1) : undefined;
        if (latest?.id !== undefined && placed.has(latest.key) && placed.get(latest.key).index !== latest.index)
          latest = carrierAt(messages, messages.length - 1, true);
        if (clearChildCapsules) {
          let replacement;
          for (const [noteKey] of placed) {
            const span = notes.get(noteKey).childCapsules?.at(-1);
            if (span && (!replacement || span.delivery > replacement.delivery))
              replacement = span;
          }
          for (const [noteKey, note] of notes) {
            if (!note.childCapsules)
              continue;
            const text = withoutChildCapsules(note.text, note.childCapsules, replacement);
            if (text)
              notes.set(noteKey, { ...note, text, childCapsules: undefined });
            else {
              notes.delete(noteKey);
              placed.delete(noteKey);
            }
          }
          lastCapsule = undefined;
        }
        let consumed = false, recorded = false;
        if (!latest)
          rearm();
        else {
          const before = notes.get(latest.key);
          const hintNote = hint ? hintText(hint) : "";
          const due = hintNote ? [hintNote] : [];
          const standing = (last, text) => !last || last.text !== text || !placed.has(last.key);
          const capsuleDue = !!capsule && standing(lastCapsule, capsule);
          if (capsuleDue)
            due.push(capsule);
          let refusalDue;
          if (refusalRead === "read" && standing(lastRefusal, refusal))
            refusalDue = refusal;
          else if (refusalRead === "cleared" && lastReal && placed.has(lastReal.key) && !(lastCleared && placed.has(lastCleared.key)))
            refusalDue = CLEARED_REFUSAL;
          if (refusalDue !== undefined)
            due.push(refusalDue);
          const text = [...before ? [before.text] : [], ...due.length ? [due.join(NOTE_SEPARATOR)] : []].join(NOTE_SEPARATOR);
          if (!due.length || Buffer.byteLength(text) <= MAX_NOTE_BYTES) {
            if (due.length) {
              const capsuleStart = (before ? before.text.length + NOTE_SEPARATOR.length : 0) + (hintNote ? hintNote.length + NOTE_SEPARATOR.length : 0);
              const childCapsules = capsuleDue && childCapsule ? [...before?.childCapsules ?? [], { start: capsuleStart, end: capsuleStart + capsule.length, delivery: ++delivered.capsules }] : before?.childCapsules;
              notes.delete(latest.key);
              notes.set(latest.key, { key: latest.key, id: latest.id, index: latest.index, text, childCapsules });
              placed.set(latest.key, latest);
              if (capsuleDue)
                lastCapsule = { text: capsule, key: latest.key };
              if (refusalDue !== undefined) {
                lastRefusal = { text: refusalDue, key: latest.key };
                if (refusalDue === CLEARED_REFUSAL)
                  lastCleared = lastRefusal;
                else if (refusalDue.startsWith(REFUSAL_HEADER)) {
                  lastReal = lastRefusal;
                  lastCleared = undefined;
                }
              }
              recorded = true;
            }
            consumed = true;
          } else
            rearm();
        }
        let bytes = 0;
        for (const note of notes.values())
          bytes += Buffer.byteLength(note.text);
        while (notes.size > MAX_NOTE_CARRIERS || bytes > MAX_NOTE_BYTES) {
          const victim = [...notes.values()].find((note) => !placed.has(note.key)) ?? notes.values().next().value;
          notes.delete(victim.key);
          placed.delete(victim.key);
          bytes -= Buffer.byteLength(victim.text);
        }
        applyNotes(messages, placed, notes);
        if (current || recorded) {
          memories.delete(notesKey(event.sessionID));
          memories.set(notesKey(event.sessionID), { owner: owner(), bytes, notes, capsule: lastCapsule, refusal: lastRefusal, real: lastReal, cleared: lastCleared });
          let held = 0;
          for (const memory of memories.values())
            held += memory.bytes;
          for (const [oldest, memory] of memories) {
            if (memories.size <= MAX_NOTE_SESSIONS && held <= MAX_PROCESS_NOTE_BYTES)
              break;
            memories.delete(oldest);
            held -= memory.bytes;
          }
        }
        if (consumed) {
          const remaining = (pending.get(sessionKey) ?? 0) & ~7;
          if (remaining)
            pending.set(sessionKey, remaining);
          else
            pending.delete(sessionKey);
        }
      } catch {
        pending.delete(key(event.sessionID));
        eligibility.delete(key(event.sessionID));
        try {
          removeOwned();
        } catch {}
      }
    };
    registrations.push(await ctx.session.hook("context", context));
    onContext?.(context);
    if (recovery) {
      const abort = new AbortController;
      let registration;
      let events;
      stopRecovery = async () => {
        abort.abort();
        await events;
      };
      try {
        const stream = ctx.event.subscribe({ signal: abort.signal });
        if (!stream || typeof stream[Symbol.asyncIterator] !== "function")
          throw new Error("unsupported");
        registration = await ctx.session.hook("compaction", (event) => {
          if (disposed || !control() || !source.verified || !boundedID(event.sessionID) || !identifier2(event.sessionID))
            return;
          const sessionKey = key(event.sessionID), observed = Date.now();
          const attempt = { ...compactions.get(sessionKey) ?? { seq: 0, fence: eventFloor, pending: false } };
          if (!Number.isFinite(observed) || observed <= Math.max(eventFloor, attempt.fence)) {
            attempt.pending = false;
            clearWindow(attempt);
            retain(sessionKey, attempt, eventFloor);
            return;
          }
          attempt.pending = false;
          if (attempt.lastHook !== undefined && observed < attempt.lastHook)
            attempt.ambiguous = true;
          attempt.firstHook ??= observed;
          attempt.lastHook = observed;
          retain(sessionKey, attempt, observed);
        });
        recoveryAvailable = true;
        events = (async () => {
          try {
            for await (const event of stream) {
              if (event.type !== "session.compaction.started" && event.type !== "session.compaction.ended" && event.type !== "session.compaction.failed")
                continue;
              if (disposed || !control() || !source.verified)
                continue;
              const { sessionID, reason } = event.data;
              if (!identifier2(sessionID) || !boundedID(event.id) || !Number.isSafeInteger(event.durable.seq) || event.durable.seq < 1 || event.durable.aggregateID !== sessionID || !Number.isFinite(event.created) || event.location?.directory !== ctx.location.directory || reason !== "auto" && reason !== "manual")
                continue;
              const sessionKey = key(sessionID);
              if (event.created <= eventFloor) {
                eventFloor = Math.max(eventFloor, compactions.get(sessionKey)?.fence ?? eventFloor);
                compactions.delete(sessionKey);
                continue;
              }
              const eventKey = JSON.stringify([sessionKey, event.id]);
              const previous = compactions.get(sessionKey);
              if (replay.has(eventKey) || previous && event.durable.seq <= previous.seq)
                continue;
              remember(replay, eventKey, 256);
              const started = event.type === "session.compaction.started";
              const ended = event.type === "session.compaction.ended";
              const next = { ...previous ?? { seq: 0, fence: eventFloor, pending: false } };
              next.seq = event.durable.seq;
              next.pending = false;
              if (event.created <= next.fence || event.created > Date.now()) {
                clearWindow(next);
              } else if (started) {
                if (next.start)
                  next.ambiguous = true;
                next.start = { reason, created: event.created };
              } else {
                next.pending = ended && !next.ambiguous && next.start?.reason === reason && next.firstHook !== undefined && next.lastHook !== undefined && next.start.created < next.firstHook && next.firstHook <= next.lastHook && next.lastHook < event.created;
                clearWindow(next);
                next.fence = Math.max(next.fence, event.created);
              }
              retain(sessionKey, next, event.created);
            }
          } catch {} finally {
            recoveryAvailable = false;
            retireRecovery();
            try {
              await registration?.dispose();
            } catch {}
          }
        })();
      } catch {
        abort.abort();
        recoveryAvailable = false;
        retireRecovery();
        try {
          await registration?.dispose();
        } catch {}
      }
    }
    return dispose;
  } catch (error) {
    await dispose();
    throw error;
  }
}

// plugin/subagent-runs.ts
import { randomUUID as randomUUID5 } from "node:crypto";
import { setImmediate as nextTurn } from "node:timers/promises";
var integerTime = (v) => Number.isSafeInteger(v) && Number(v) >= 0;
var contended = (e) => e instanceof ProgressError && e.code === "busy";
var PUBLISH_BATCH = 25;
var IDENTITY_WAITERS = 32;
var IDENTITY_MS = 1000;
var object = (v) => !!v && typeof v === "object" && !Array.isArray(v);
function createRunCapture(ctx, options) {
  const { store, sourceId } = options;
  store.installSubagentRuns();
  const now = options.now ?? Date.now, abort = new AbortController;
  let disposed = false, draining = false;
  let epoch = store.beginRunObservation(), generation = store.runControl().generation;
  const lookups = new Set;
  let producer = randomUUID5();
  const physicalRecoveryRoots = new Set;
  const waiting = [];
  let physicalReads = 0, lastRecoveryPosition = 0;
  const deadlineExpired = Error("capture-deadline");
  const active = () => !disposed && !abort.signal.aborted && options.alive?.() !== false;
  const key = (e) => ({ source: sourceId, parent: e.sessionID, message: e.messageID, call: e.id });
  const valid = (e) => ["subagent", "task"].includes(e.tool) && [e.sessionID, e.messageID, e.id].every(identifier2);
  const observationStarted = () => {
    epoch = store.beginRunObservation();
    generation = store.runControl().generation;
    producer = randomUUID5();
  };
  let missed = false;
  const recordLoss = () => {
    store.runCaptureUnavailable();
    epoch = store.runObservationEpoch();
    producer = randomUUID5();
    missed = false;
  };
  const currentEpoch = () => {
    if (missed)
      recordLoss();
    if (store.runControl().generation !== generation || store.runObservationInterrupted(epoch))
      observationStarted();
    return epoch;
  };
  const unavailable = () => {
    if (disposed || abort.signal.aborted)
      return;
    missed = true;
    if (!active())
      return;
    try {
      recordLoss();
    } catch {}
  };
  let unfinished;
  const claim = (root, requestId) => {
    const job = store.claimRunRecovery(sourceId, root, requestId);
    if (job)
      unfinished = { job, state: "failed" };
    return job;
  };
  const settle = (state = unfinished?.state) => {
    if (!unfinished || !state)
      return;
    unfinished.state = state;
    store.finishRunRecovery(unfinished.job, state);
    unfinished = undefined;
  };
  async function nativeRead(read, timeoutMs) {
    if (physicalReads >= 2)
      throw Error("capture-unavailable");
    const controller = new AbortController, signal = AbortSignal.any([controller.signal, abort.signal]);
    physicalReads++;
    const pending = (async () => read(signal))().finally(() => {
      physicalReads--;
      waiting.shift()?.();
    });
    let cancel = () => {};
    const cancelled = new Promise((_, reject) => {
      cancel = () => reject(signal.reason);
      signal.addEventListener("abort", cancel, { once: true });
      if (signal.aborted)
        cancel();
    });
    const timeout = setTimeout(() => controller.abort(deadlineExpired), Math.ceil(timeoutMs));
    timeout.unref();
    try {
      return await Promise.race([pending, cancelled]);
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener("abort", cancel);
      controller.abort();
    }
  }
  function recoveryRead(root, read, timeoutMs) {
    return nativeRead(async (signal) => {
      physicalRecoveryRoots.add(root);
      try {
        return await read(signal);
      } finally {
        physicalRecoveryRoots.delete(root);
      }
    }, timeoutMs);
  }
  async function identity(id) {
    const deadline = performance.now() + IDENTITY_MS;
    while (physicalReads >= 2) {
      const left = deadline - performance.now();
      if (left <= 0 || waiting.length >= IDENTITY_WAITERS)
        throw deadlineExpired;
      await new Promise((resolve) => {
        const wake = () => {
          clearTimeout(timer);
          const at = waiting.indexOf(wake);
          if (at >= 0)
            waiting.splice(at, 1);
          resolve();
        };
        const timer = setTimeout(wake, Math.ceil(left));
        timer.unref();
        waiting.push(wake);
      });
      if (!active())
        throw Error("capture-unavailable");
    }
    return nativeRead((signal) => options.identity(id, () => active() && !signal.aborted, signal), Math.max(1, deadline - performance.now()));
  }
  async function before(e) {
    if (!valid(e))
      return;
    if (!active()) {
      unavailable();
      return;
    }
    try {
      const c = store.runControl();
      if (!c.enabled)
        return;
      const at = now(), observedEpoch = currentEpoch();
      const actor = await identity(e.sessionID);
      if (!active())
        throw Error("capture-unavailable");
      if (store.runControl().generation !== c.generation)
        return;
      if (actor.directory !== ctx.location.directory || !actor.ancestry)
        return;
      store.beforeRun(key(e), actor, e.tool, e.input, at, observedEpoch);
    } catch {
      unavailable();
    }
  }
  async function resolveAfter(e) {
    try {
      const c = store.runControl();
      if (!c.enabled)
        return;
      const output = e.status === "completed" && object(e.result?.output) ? e.result.output : undefined;
      if (e.tool !== "subagent" || !identifier2(output?.sessionID) || !["running", "completed"].includes(output?.status)) {
        store.afterRun(key(e), c.generation, undefined, e.status === "error" ? "failed-unconfirmed" : "unconfirmed");
        return;
      }
      const child = await identity(output.sessionID);
      if (!active() || child.directory !== ctx.location.directory)
        throw Error("capture-unavailable");
      store.afterRun(key(e), c.generation, child, "returned");
    } catch {
      if (active())
        try {
          store.afterRun(key(e), store.runControl().generation, undefined, "unconfirmed");
        } catch {}
      unavailable();
    }
  }
  function after(e) {
    if (!valid(e))
      return;
    if (!active()) {
      unavailable();
      return;
    }
    if (lookups.size >= IDENTITY_WAITERS) {
      try {
        store.afterRun(key(e), store.runControl().generation, undefined, "unconfirmed");
      } catch {}
      unavailable();
      return;
    }
    const job = resolveAfter(e);
    lookups.add(job);
    job.finally(() => lookups.delete(job));
  }
  function event(e) {
    if (e.type === "session.tool.failed") {
      const d = e.data;
      if (!object(d) || ![d.sessionID, d.assistantMessageID, d.id].every(identifier2) || e.location !== undefined && e.location?.directory !== ctx.location.directory)
        return;
      if (!active()) {
        unavailable();
        return;
      }
      try {
        store.afterRun({ source: sourceId, parent: d.sessionID, message: d.assistantMessageID, call: d.id }, store.runControl().generation, undefined, "failed-unconfirmed");
      } catch {
        unavailable();
      }
      return;
    }
    if (!e.type?.startsWith("session.execution."))
      return;
    const d = e.data, state = e.type.slice("session.execution.".length);
    if (!["started", "succeeded", "failed", "interrupted"].includes(state) || !object(d) || !identifier2(d.sessionID) || !identifier2(e.id) || !Number.isSafeInteger(e.created) || e.created < 0 || !Number.isSafeInteger(e.durable?.seq) || e.durable.seq < 0 || e.durable.aggregateID !== d.sessionID || e.location !== undefined && e.location?.directory !== ctx.location.directory)
      return;
    const observation = { source: sourceId, child: d.sessionID, id: e.id, sequence: e.durable.seq, at: e.created, state: state === "started" ? "running" : state, errorType: state === "failed" ? safeErrorType(d.error?.type) : null, interruptionReason: state === "interrupted" && ["user", "shutdown", "superseded", "inactivity"].includes(d.reason) ? d.reason : state === "interrupted" ? "unknown" : null };
    if (!active()) {
      unavailable();
      return;
    }
    try {
      epoch = store.observeExecution(observation, currentEpoch());
    } catch {
      unavailable();
    }
  }
  async function drain() {
    if (!active())
      return;
    if (missed)
      unavailable();
    try {
      store.maintainRunRecovery(sourceId, ctx.location.directory, producer);
    } catch (error) {
      if (!contended(error))
        unavailable();
      return;
    }
    if (draining)
      return;
    draining = true;
    try {
      settle();
      if (physicalReads >= 2)
        return;
      const request = store.pendingRunRecoveryAt(sourceId, ctx.location.directory, lastRecoveryPosition, [...physicalRecoveryRoots]);
      if (!request)
        return;
      lastRecoveryPosition = request.position;
      const { root, requestId } = request, started = performance.now();
      const remaining = () => RUN_LIMITS.elapsedMs - (performance.now() - started);
      let nativeRoot;
      if (!active())
        return;
      try {
        nativeRoot = await recoveryRead(root, (signal) => ctx.session.get({ sessionID: root }, { signal }), remaining());
      } catch (error) {
        if (!active())
          return;
        if (claim(root, requestId))
          settle(error === deadlineExpired ? "partial" : "failed");
        return;
      }
      if (!active() || nativeRoot.id !== root || nativeRoot.location.directory !== ctx.location.directory)
        return;
      const job = claim(root, requestId);
      if (!job)
        return;
      const alive = () => active() && store.runRecoveryAlive(job);
      try {
        const work = store.runRecoveryWork(job), queue = work.queue, seen = new Set(work.seen);
        let calls = 1, discovered = 0, paused = false, incomplete = work.incomplete ?? false;
        while (queue.length && !paused && alive()) {
          const parent = queue[0], visitedCursors = new Set;
          for (;; ) {
            if (!alive())
              return;
            const timeLeft = remaining();
            if (calls >= RUN_LIMITS.calls || timeLeft <= 0 || physicalReads >= 2) {
              paused = true;
              break;
            }
            const cursor = parent.cursor;
            visitedCursors.add(cursor);
            calls++;
            let page;
            try {
              page = await recoveryRead(root, (signal) => ctx.session.list({ parentID: parent.id, limit: 50, ...cursor ? { cursor } : {}, directory: ctx.location.directory }, { signal }), timeLeft);
            } catch (error) {
              if (error !== deadlineExpired)
                throw error;
              paused = true;
              break;
            }
            if (!alive())
              return;
            if (!Array.isArray(page?.data) || page.data.length > 50) {
              incomplete = true;
              break;
            }
            const admitted = [];
            for (const s of page.data) {
              if (!identifier2(s?.id) || s.parentID !== parent.id || s.location?.directory !== ctx.location.directory || s.projectID !== nativeRoot.projectID) {
                incomplete = true;
                continue;
              }
              if (seen.has(s.id))
                continue;
              const t = s.time;
              if (parent.depth >= RUN_LIMITS.depth || seen.size >= RUN_LIMITS.total || !integerTime(t?.created) || !integerTime(t.updated)) {
                incomplete = true;
                continue;
              }
              if (discovered >= RUN_LIMITS.traversal) {
                paused = true;
                break;
              }
              seen.add(s.id);
              discovered++;
              admitted.push({ id: s.id, parent: parent.id, agent: s.agent ?? null, title: s.title ?? null, createdAt: t.created, updatedAt: t.updated, idleAt: integerTime(t.idle) ? t.idle : null, outcome: ["succeeded", "failed", "interrupted"].includes(String(s.outcome)) ? s.outcome : null });
            }
            for (let i = 0;i < admitted.length; i += PUBLISH_BATCH) {
              const batch = admitted.slice(i, i + PUBLISH_BATCH);
              if (!store.publishRunHistory(job, batch, active))
                return;
              for (const s of batch)
                queue.push({ id: s.id, depth: parent.depth + 1 });
              await nextTurn();
              if (disposed || abort.signal.aborted)
                return;
            }
            if (paused)
              break;
            const next = page.cursor?.next;
            if (next == null)
              break;
            if (typeof next !== "string" || !next.length || Buffer.byteLength(next) > RUN_LIMITS.cursorBytes || visitedCursors.has(next)) {
              incomplete = true;
              break;
            }
            parent.cursor = next;
          }
          if (!paused)
            queue.shift();
        }
        if (alive()) {
          if (paused || incomplete) {
            store.saveRunRecoveryWork(job, queue.length ? { queue, seen: [...seen], ...incomplete ? { incomplete: true } : {} } : { queue: [{ id: root, depth: 0 }], seen: [root] });
            settle("partial");
          } else
            settle("complete");
        }
      } catch {
        if (active())
          settle();
      }
    } catch (error) {
      if (!contended(error))
        unavailable();
    } finally {
      draining = false;
    }
  }
  const timer = setInterval(() => {
    drain();
  }, 3000);
  timer.unref();
  return { before, after, event, drain, currentEpoch, observationStarted, unavailable, settled: async () => {
    await Promise.all([...lookups]);
  }, dispose() {
    if (disposed)
      return;
    if (missed)
      unavailable();
    disposed = true;
    try {
      store.beginRunObservation();
    } catch {}
    abort.abort();
    for (const wake of waiting.splice(0))
      wake();
    clearInterval(timer);
  } };
}

// plugin/delegation.ts
async function registerDelegation(ctx, options) {
  options.store.installDelegationControl();
  const capture = createRunCapture(ctx, { store: options.store, sourceId: options.sourceId, identity: options.identity, alive: options.alive });
  const abort = new AbortController, registrations = [];
  let disposed = false, events;
  async function dispose() {
    if (disposed)
      return;
    disposed = true;
    capture.dispose();
    abort.abort();
    for (const r of registrations.splice(0))
      try {
        await r.dispose();
      } catch {}
    await events;
  }
  try {
    registrations.push(await ctx.tool.hook("execute.before", (event) => capture.before(event)));
    registrations.push(await ctx.tool.hook("execute.after", (event) => capture.after(event)));
    try {
      capture.observationStarted();
      const stream = ctx.event.subscribe({ signal: abort.signal });
      events = (async () => {
        try {
          for await (const event of stream) {
            if (disposed)
              break;
            capture.event(event);
          }
        } catch {} finally {
          if (!disposed)
            capture.unavailable();
        }
      })();
    } catch {
      capture.unavailable();
    }
    return { declare: (value, actor) => options.store.declareDelegation(value, actor), dispose, currentEpoch: capture.currentEpoch, drainRuns: capture.drain, settledRuns: capture.settled, settled: capture.settled };
  } catch (e) {
    await dispose();
    throw e;
  }
}

// plugin/identity.ts
import path9 from "node:path";
async function sessionIdentity(ctx, source, sessionID, agent, guard) {
  const checkpoint = () => {
    if (guard)
      requireProgress(guard.alive(), "binding");
  };
  checkpoint();
  let s;
  try {
    s = await ctx.session.get({ sessionID }, guard ? { signal: guard.signal } : undefined);
  } catch {
    throw new ProgressError("binding");
  }
  checkpoint();
  requireProgress(s.id === sessionID && path9.isAbsolute(s.location.directory), "binding");
  const ancestry = [], seen = new Set([s.id]);
  let parent = s.parentID, known = true;
  while (parent) {
    if (seen.has(parent) || ancestry.length >= 32) {
      known = false;
      break;
    }
    seen.add(parent);
    ancestry.push(parent);
    checkpoint();
    try {
      const ancestor = await ctx.session.get({ sessionID: parent }, guard ? { signal: guard.signal } : undefined);
      checkpoint();
      if (guard)
        requireProgress(ancestor.id === parent, "binding");
      if (guard?.sameScope)
        requireProgress(ancestor.location.directory === s.location.directory && ancestor.projectID === s.projectID, "binding");
      parent = ancestor.parentID;
    } catch {
      known = false;
      break;
    }
  }
  return { sourceId: source.id, sessionId: s.id, agent: agent === "unknown" ? s.agent ?? "unknown" : agent, directory: s.location.directory, projectId: s.projectID, parentId: s.parentID ?? null, ancestry: known ? ancestry : null, verifiedSource: source.verified };
}

// plugin/index.ts
var plugin_default = define({ id: "agent-progress", setup: (ctx) => setupCompanion(ctx, () => {
  const b = readManagedBinding();
  if (b)
    requireProgress(!lstatSync7(path10.join(b.source.configRoot, "plugins/agent-progress"), { throwIfNoEntry: false }), "binding");
  return b;
}, true) });
function setupLegacy(ctx, file) {
  return setupCompanion(ctx, () => {
    const b = readBinding(file), roots = managedSourceRoots();
    requireProgress(roots.configRoot === b.source.configRoot && roots.dataRoot === b.source.dataRoot, "binding");
    return b;
  }, false);
}
var START_RETRY_MS = 5000;
async function setupCompanion(ctx, read, managed) {
  let b, store, active = false, retired = false;
  const abort = new AbortController;
  let starting;
  let deactivate;
  let delegation;
  let firstContext;
  let skill;
  let retryAt = 0;
  let dormant;
  function alive() {
    return !retired && !abort.signal.aborted;
  }
  function guard() {
    requireProgress(alive() && active && store, "storage");
    try {
      requireProgress(canonical(read()) === canonical(b), "binding");
    } catch (e) {
      if (transientReadError(e))
        throw new ProgressError("busy");
      retired = true;
      abort.abort();
      cleanup();
      throw e;
    }
  }
  function authorized() {
    try {
      guard();
      return true;
    } catch {
      return false;
    }
  }
  async function readDetail(current, source, plan, page) {
    const deadline = performance.now() + 2250;
    const pause = 25;
    try {
      return current.detail(source, plan, page, page === 0);
    } catch (error) {
      if (!(error instanceof ProgressError) || error.code !== "busy" || deadline - performance.now() <= pause)
        throw error;
      try {
        await delay2(pause, undefined, { signal: abort.signal });
      } catch {
        throw error;
      }
      guard();
      if (deadline - performance.now() < 1000)
        throw error;
      const result = current.detail(source, plan, page, page === 0);
      if (performance.now() >= deadline)
        throw error;
      return result;
    }
  }
  async function cleanup(keepDormant = false) {
    const pending = [delegation?.dispose(), deactivate?.(), ...keepDormant ? [skill?.dispose()] : [dormant?.dispose()]];
    delegation = undefined;
    deactivate = undefined;
    skill = undefined;
    firstContext = undefined;
    if (!keepDormant)
      dormant = undefined;
    try {
      await Promise.allSettled(pending);
    } finally {
      const opened = store;
      store = undefined;
      try {
        opened?.close();
      } catch {}
    }
  }
  async function initialize() {
    requireProgress(alive(), "storage");
    if (active) {
      guard();
      return true;
    }
    if (starting)
      return starting;
    starting = (async () => {
      const selected = read();
      if (!selected)
        return false;
      b = selected;
      const locked = () => {
        retryAt = performance.now() + START_RETRY_MS;
        return new ProgressError("busy");
      };
      try {
        store = new Store(b.database);
      } catch (e) {
        throw storageError(e).code === "busy" ? locked() : e;
      }
      try {
        verifyStore(store, b);
        store.bindReads(b.source.id, b.source.verified);
        const check = () => {
          requireProgress(alive(), "storage");
          requireProgress(canonical(read()) === canonical(b), "binding");
        };
        const path = Info12.fields.path.make(fileURLToPath2(new URL("./SKILL.md", import.meta.url)));
        skill = await ctx.skill.transform((editor) => {
          editor.add({ id: ID12.make(COORDINATION_SKILL), name: Name2.make("Agent progress: coordination"), description: "Agent Progress only: load before op=delegate, link, stage, commit, bind, relate or handoff, or reopening a plan.", path, content: COORDINATION });
          editor.add({ id: ID12.make(REPORTING_SKILL), name: Name2.make("Agent progress"), description: "Load before the first progress report of a plan you write, receive or coordinate, OpenSpec changes included.", path, content: REPORTING });
        });
        check();
        const control = store.db.prepare("SELECT enabled FROM meta WHERE singleton=1");
        deactivate = await registerActivation(ctx, b.source, () => {
          try {
            guard();
            return control.get()?.enabled === 1;
          } catch {
            return;
          }
        }, {
          storeId: b.storeId,
          read: (request) => store.resumePlans(request),
          refusals: (sessionID) => store.delegationRefusals(b.source.id, sessionID),
          identity: (sessionID, alive, signal) => identity(sessionID, "unknown", { alive, signal })
        }, (callback) => {
          firstContext = callback;
        });
        check();
        delegation = await registerDelegation(ctx, {
          store,
          sourceId: b.source.id,
          alive: authorized,
          identity: (sessionID, observing, signal) => sessionIdentity(ctx, b.source, sessionID, "unknown", { alive: () => authorized() && observing(), signal, sameScope: true })
        });
        check();
        store.observeLoaded(b.source.id, b.installId, activationFingerprint({ ...b, version: managed ? RELEASE : b.version }, readFileSync3(fileURLToPath2(import.meta.url)), readFileSync3(new URL("./SKILL.md", import.meta.url))));
        active = true;
        return true;
      } catch (e) {
        if (alive() && storageError(e).code === "busy") {
          await cleanup(true);
          throw locked();
        }
        retired = true;
        abort.abort();
        await cleanup();
        throw e;
      }
    })();
    try {
      return await starting;
    } finally {
      starting = undefined;
    }
  }
  async function identity(sessionID, agent, guard) {
    return sessionIdentity(ctx, b.source, sessionID, agent, guard ?? { alive, signal: abort.signal });
  }
  try {
    dormant = await ctx.session.hook("context", async (event) => {
      if (active || !alive() || performance.now() < retryAt)
        return;
      try {
        if (await initialize())
          await firstContext?.(event);
      } catch {}
    });
    await ctx.tool.transform((editor) => {
      editor.namespace({ name: "agent_progress", description: "Deliberate plan progress; never inferred from activity." });
      editor.add({
        name: "report",
        description: REPORT_DESCRIPTION,
        input: REPORT_SCHEMA,
        options: { namespace: "agent_progress", codemode: false },
        execute: async (value, caller) => {
          try {
            const r = parseReportRequest(value);
            requireProgress(await initialize(), "binding");
            guard();
            const current = store;
            const captureReport = async (reference, directory, sourceId, plan, handoff, previous) => {
              let refusal;
              const check = () => {
                try {
                  current.assertReportable(sourceId, plan, handoff);
                } catch (e) {
                  refusal = e;
                  throw e;
                }
              };
              const captured = await captureDocument(reference, directory, async (resource) => {
                check();
                await ctx.permission.assert({ sessionID: caller.sessionID, agent: caller.agent, source: { type: "tool", messageID: caller.messageID, id: caller.id }, action: "read", resources: [resource] });
                check();
              }, previous);
              if (refusal)
                throw refusal;
              return captured;
            };
            const observedAt = Date.now(), observedEpoch = r.op === "handoff" ? delegation.currentEpoch() : undefined;
            const actor = await identity(caller.sessionID, caller.agent);
            guard();
            if (r.op === "handoff") {
              const child = actor;
              const previous = r.taskUpdate ? current.get(child.sourceId, r.taskUpdate.plan) : undefined;
              const reference = previous?.document.path;
              if (reference)
                current.assertReportable(child.sourceId, r.taskUpdate.plan, true);
              const captured = reference ? await captureReport(reference, child.directory, child.sourceId, r.taskUpdate.plan, true, { ...previous.document, canonicalPath: previous.boundCanonicalPath }) : undefined;
              guard();
              return { content: JSON.stringify(current.handoff(r, child, observedAt, observedEpoch, captured)) };
            }
            if (r.op === "read") {
              const view = await readDetail(current, actor.sourceId, r.plan, r.page ?? 0);
              guard();
              return { content: JSON.stringify(r.page === undefined ? { plan: r.plan, rev: view.plan.revision, structuralRev: view.plan.structuralRevision, lifecycle: view.plan.lifecycle, counts: view.plan.counts, documentState: view.plan.document.state, detailPageSize: 20 } : view) };
            }
            if (r.op === "delegate") {
              requireProgress(delegation, "binding");
              return { content: JSON.stringify(delegation.declare(r, actor)) };
            }
            if (r.op === "relate") {
              let child;
              if (r.action === "set" && r.relation?.kind === "child-plan") {
                const targetOwner = current.get(actor.sourceId, r.relation.plan)?.sessionId;
                if (targetOwner && targetOwner !== actor.sessionId) {
                  try {
                    child = await identity(targetOwner, "unknown");
                  } catch {}
                }
              }
              guard();
              return { content: JSON.stringify(current.apply(r, actor, undefined, child)) };
            }
            const previous = current.get(actor.sourceId, r.plan);
            let child;
            const childID = r.child ?? r.attributed;
            if (childID) {
              try {
                child = await identity(childID, "unknown");
              } catch {
                throw new ProgressError("assignment");
              }
            }
            const reference = r.source ?? previous?.document.path;
            if (reference && r.op !== "stage")
              current.assertReportable(actor.sourceId, r.plan);
            const capture = reference && r.op !== "stage" ? await captureReport(reference, actor.directory, actor.sourceId, r.plan, false, r.op === "bind" || r.op === "start" ? undefined : previous ? { ...previous.document, canonicalPath: previous.boundCanonicalPath } : undefined) : undefined;
            guard();
            requireProgress(current.list({ limit: 1 }).captureEnabled, "disabled");
            const receipt = current.apply(r, actor, capture, child);
            return { content: JSON.stringify(receipt) };
          } catch (e) {
            const error = e instanceof ProgressError ? e : storageError(e);
            return { content: JSON.stringify({ error: error.code, ...error.revision !== undefined ? { rev: error.revision } : {}, ...error.code === "invalid" && error.hint ? { hint: error.hint } : {}, ...e instanceof PendingDelegationError ? { hint: PARALLEL_DELEGATION_HINT } : {} }) };
          }
        }
      });
    });
    await ctx.rpc.register(ProgressStatus, { inspect: async () => {
      guard();
      const tool = (await ctx.tool.list()).find((t) => t.id === "agent_progress_report");
      guard();
      return { protocolVersion: 2, version: managed ? RELEASE : b.version, storeId: b.storeId, sourceId: b.source.id, captureEnabled: store.list({ limit: 1 }).captureEnabled, toolAvailable: !!tool, codemodeDisabled: tool?.options?.codemode === false };
    } });
    try {
      await initialize();
    } catch (e) {
      if (!alive() || !(e instanceof ProgressError) || e.code !== "busy")
        throw e;
    }
    return async () => {
      retired = true;
      abort.abort();
      const cleaning = cleanup();
      await starting?.catch(() => {});
      await cleaning;
      await cleanup();
    };
  } catch (error) {
    retired = true;
    abort.abort();
    await cleanup();
    throw error;
  }
}
export {
  plugin_default as default,
  setupLegacy
};
