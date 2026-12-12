var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __commonJS = (cb, mod) => function __require() {
  return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key2 of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key2) && key2 !== except)
        __defProp(to, key2, { get: () => from[key2], enumerable: !(desc = __getOwnPropDesc(from, key2)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// node_modules/ajv/dist/runtime/ucs2length.js
var require_ucs2length = __commonJS({
  "node_modules/ajv/dist/runtime/ucs2length.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    function ucs2length(str) {
      const len = str.length;
      let length = 0;
      let pos = 0;
      let value;
      while (pos < len) {
        length++;
        value = str.charCodeAt(pos++);
        if (value >= 55296 && value <= 56319 && pos < len) {
          value = str.charCodeAt(pos);
          if ((value & 64512) === 56320)
            pos++;
        }
      }
      return length;
    }
    exports.default = ucs2length;
    ucs2length.code = 'require("ajv/dist/runtime/ucs2length").default';
  }
});

// validate-document.cjs
var require_validate_document = __commonJS({
  "validate-document.cjs"(exports, module) {
    "use strict";
    module.exports = validate20;
    module.exports.default = validate20;
    var func0 = Object.prototype.hasOwnProperty;
    var schema37 = { "type": "object", "minProperties": 1, "additionalProperties": false, "properties": { "bold": { "const": true }, "italic": { "const": true }, "strike": { "const": true }, "underline": { "const": true }, "code": { "const": true }, "highlight": { "enum": ["yellow", "green", "blue", "pink"] }, "font": { "enum": ["averia-light", "averia", "averia-bold", "averia-light-italic", "averia-italic", "averia-bold-italic"] }, "link": { "type": "string", "minLength": 1 } } };
    var func81 = require_ucs2length().default;
    function validate25(data, { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {}) {
      let vErrors = null;
      let errors = 0;
      const evaluated0 = validate25.evaluated;
      if (evaluated0.dynamicProps) {
        evaluated0.props = void 0;
      }
      if (evaluated0.dynamicItems) {
        evaluated0.items = void 0;
      }
      if (errors === 0) {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          let missing0;
          if ((data.text === void 0 || !func0.call(data, "text")) && (missing0 = "text")) {
            validate25.errors = [{ instancePath, schemaPath: "#/required", keyword: "required", params: { missingProperty: missing0 }, message: "must have required property '" + missing0 + "'" }];
            return false;
          } else {
            const _errs1 = errors;
            for (const key0 of Object.keys(data)) {
              if (!(key0 === "text" || key0 === "marks")) {
                validate25.errors = [{ instancePath, schemaPath: "#/additionalProperties", keyword: "additionalProperties", params: { additionalProperty: key0 }, message: "must NOT have additional properties" }];
                return false;
                break;
              }
            }
            if (_errs1 === errors) {
              if (data.text !== void 0 && func0.call(data, "text")) {
                const _errs2 = errors;
                if (typeof data.text !== "string") {
                  validate25.errors = [{ instancePath: instancePath + "/text", schemaPath: "#/properties/text/type", keyword: "type", params: { type: "string" }, message: "must be string" }];
                  return false;
                }
                var valid0 = _errs2 === errors;
              } else {
                var valid0 = true;
              }
              if (valid0) {
                if (data.marks !== void 0 && func0.call(data, "marks")) {
                  let data1 = data.marks;
                  const _errs4 = errors;
                  const _errs5 = errors;
                  if (errors === _errs5) {
                    if (data1 && typeof data1 == "object" && !Array.isArray(data1)) {
                      if (Object.keys(data1).length < 1) {
                        validate25.errors = [{ instancePath: instancePath + "/marks", schemaPath: "#/$defs/marks/minProperties", keyword: "minProperties", params: { limit: 1 }, message: "must NOT have fewer than 1 properties" }];
                        return false;
                      } else {
                        const _errs7 = errors;
                        for (const key1 of Object.keys(data1)) {
                          if (!(key1 === "bold" || key1 === "italic" || key1 === "strike" || key1 === "underline" || key1 === "code" || key1 === "highlight" || key1 === "font" || key1 === "link")) {
                            validate25.errors = [{ instancePath: instancePath + "/marks", schemaPath: "#/$defs/marks/additionalProperties", keyword: "additionalProperties", params: { additionalProperty: key1 }, message: "must NOT have additional properties" }];
                            return false;
                            break;
                          }
                        }
                        if (_errs7 === errors) {
                          if (data1.bold !== void 0 && func0.call(data1, "bold")) {
                            const _errs8 = errors;
                            if (true !== data1.bold) {
                              validate25.errors = [{ instancePath: instancePath + "/marks/bold", schemaPath: "#/$defs/marks/properties/bold/const", keyword: "const", params: { allowedValue: true }, message: "must be equal to constant" }];
                              return false;
                            }
                            var valid2 = _errs8 === errors;
                          } else {
                            var valid2 = true;
                          }
                          if (valid2) {
                            if (data1.italic !== void 0 && func0.call(data1, "italic")) {
                              const _errs9 = errors;
                              if (true !== data1.italic) {
                                validate25.errors = [{ instancePath: instancePath + "/marks/italic", schemaPath: "#/$defs/marks/properties/italic/const", keyword: "const", params: { allowedValue: true }, message: "must be equal to constant" }];
                                return false;
                              }
                              var valid2 = _errs9 === errors;
                            } else {
                              var valid2 = true;
                            }
                            if (valid2) {
                              if (data1.strike !== void 0 && func0.call(data1, "strike")) {
                                const _errs10 = errors;
                                if (true !== data1.strike) {
                                  validate25.errors = [{ instancePath: instancePath + "/marks/strike", schemaPath: "#/$defs/marks/properties/strike/const", keyword: "const", params: { allowedValue: true }, message: "must be equal to constant" }];
                                  return false;
                                }
                                var valid2 = _errs10 === errors;
                              } else {
                                var valid2 = true;
                              }
                              if (valid2) {
                                if (data1.underline !== void 0 && func0.call(data1, "underline")) {
                                  const _errs11 = errors;
                                  if (true !== data1.underline) {
                                    validate25.errors = [{ instancePath: instancePath + "/marks/underline", schemaPath: "#/$defs/marks/properties/underline/const", keyword: "const", params: { allowedValue: true }, message: "must be equal to constant" }];
                                    return false;
                                  }
                                  var valid2 = _errs11 === errors;
                                } else {
                                  var valid2 = true;
                                }
                                if (valid2) {
                                  if (data1.code !== void 0 && func0.call(data1, "code")) {
                                    const _errs12 = errors;
                                    if (true !== data1.code) {
                                      validate25.errors = [{ instancePath: instancePath + "/marks/code", schemaPath: "#/$defs/marks/properties/code/const", keyword: "const", params: { allowedValue: true }, message: "must be equal to constant" }];
                                      return false;
                                    }
                                    var valid2 = _errs12 === errors;
                                  } else {
                                    var valid2 = true;
                                  }
                                  if (valid2) {
                                    if (data1.highlight !== void 0 && func0.call(data1, "highlight")) {
                                      let data7 = data1.highlight;
                                      const _errs13 = errors;
                                      if (!(data7 === "yellow" || data7 === "green" || data7 === "blue" || data7 === "pink")) {
                                        validate25.errors = [{ instancePath: instancePath + "/marks/highlight", schemaPath: "#/$defs/marks/properties/highlight/enum", keyword: "enum", params: { allowedValues: schema37.properties.highlight.enum }, message: "must be equal to one of the allowed values" }];
                                        return false;
                                      }
                                      var valid2 = _errs13 === errors;
                                    } else {
                                      var valid2 = true;
                                    }
                                    if (valid2) {
                                      if (data1.font !== void 0 && func0.call(data1, "font")) {
                                        let data8 = data1.font;
                                        const _errs14 = errors;
                                        if (!(data8 === "averia-light" || data8 === "averia" || data8 === "averia-bold" || data8 === "averia-light-italic" || data8 === "averia-italic" || data8 === "averia-bold-italic")) {
                                          validate25.errors = [{ instancePath: instancePath + "/marks/font", schemaPath: "#/$defs/marks/properties/font/enum", keyword: "enum", params: { allowedValues: schema37.properties.font.enum }, message: "must be equal to one of the allowed values" }];
                                          return false;
                                        }
                                        var valid2 = _errs14 === errors;
                                      } else {
                                        var valid2 = true;
                                      }
                                      if (valid2) {
                                        if (data1.link !== void 0 && func0.call(data1, "link")) {
                                          let data9 = data1.link;
                                          const _errs15 = errors;
                                          if (errors === _errs15) {
                                            if (typeof data9 === "string") {
                                              if (func81(data9) < 1) {
                                                validate25.errors = [{ instancePath: instancePath + "/marks/link", schemaPath: "#/$defs/marks/properties/link/minLength", keyword: "minLength", params: { limit: 1 }, message: "must NOT have fewer than 1 characters" }];
                                                return false;
                                              }
                                            } else {
                                              validate25.errors = [{ instancePath: instancePath + "/marks/link", schemaPath: "#/$defs/marks/properties/link/type", keyword: "type", params: { type: "string" }, message: "must be string" }];
                                              return false;
                                            }
                                          }
                                          var valid2 = _errs15 === errors;
                                        } else {
                                          var valid2 = true;
                                        }
                                      }
                                    }
                                  }
                                }
                              }
                            }
                          }
                        }
                      }
                    } else {
                      validate25.errors = [{ instancePath: instancePath + "/marks", schemaPath: "#/$defs/marks/type", keyword: "type", params: { type: "object" }, message: "must be object" }];
                      return false;
                    }
                  }
                  var valid0 = _errs4 === errors;
                } else {
                  var valid0 = true;
                }
              }
            }
          }
        } else {
          validate25.errors = [{ instancePath, schemaPath: "#/type", keyword: "type", params: { type: "object" }, message: "must be object" }];
          return false;
        }
      }
      validate25.errors = vErrors;
      return errors === 0;
    }
    validate25.evaluated = { "props": true, "dynamicProps": false, "dynamicItems": false };
    function validate24(data, { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {}) {
      let vErrors = null;
      let errors = 0;
      const evaluated0 = validate24.evaluated;
      if (evaluated0.dynamicProps) {
        evaluated0.props = void 0;
      }
      if (evaluated0.dynamicItems) {
        evaluated0.items = void 0;
      }
      if (errors === 0) {
        if (Array.isArray(data)) {
          var valid0 = true;
          const len0 = data.length;
          for (let i0 = 0; i0 < len0; i0++) {
            const _errs1 = errors;
            if (!validate25(data[i0], { instancePath: instancePath + "/" + i0, parentData: data, parentDataProperty: i0, rootData, dynamicAnchors })) {
              vErrors = vErrors === null ? validate25.errors : vErrors.concat(validate25.errors);
              errors = vErrors.length;
            }
            var valid0 = _errs1 === errors;
            if (!valid0) {
              break;
            }
          }
        } else {
          validate24.errors = [{ instancePath, schemaPath: "#/type", keyword: "type", params: { type: "array" }, message: "must be array" }];
          return false;
        }
      }
      validate24.errors = vErrors;
      return errors === 0;
    }
    validate24.evaluated = { "items": true, "dynamicProps": false, "dynamicItems": false };
    function validate23(data, { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {}) {
      let vErrors = null;
      let errors = 0;
      const evaluated0 = validate23.evaluated;
      if (evaluated0.dynamicProps) {
        evaluated0.props = void 0;
      }
      if (evaluated0.dynamicItems) {
        evaluated0.items = void 0;
      }
      if (errors === 0) {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          let missing0;
          if ((data.type === void 0 || !func0.call(data, "type")) && (missing0 = "type") || (data.runs === void 0 || !func0.call(data, "runs")) && (missing0 = "runs")) {
            validate23.errors = [{ instancePath, schemaPath: "#/required", keyword: "required", params: { missingProperty: missing0 }, message: "must have required property '" + missing0 + "'" }];
            return false;
          } else {
            const _errs1 = errors;
            for (const key0 of Object.keys(data)) {
              if (!(key0 === "type" || key0 === "runs")) {
                validate23.errors = [{ instancePath, schemaPath: "#/additionalProperties", keyword: "additionalProperties", params: { additionalProperty: key0 }, message: "must NOT have additional properties" }];
                return false;
                break;
              }
            }
            if (_errs1 === errors) {
              if (data.type !== void 0 && func0.call(data, "type")) {
                const _errs2 = errors;
                if ("paragraph" !== data.type) {
                  validate23.errors = [{ instancePath: instancePath + "/type", schemaPath: "#/properties/type/const", keyword: "const", params: { allowedValue: "paragraph" }, message: "must be equal to constant" }];
                  return false;
                }
                var valid0 = _errs2 === errors;
              } else {
                var valid0 = true;
              }
              if (valid0) {
                if (data.runs !== void 0 && func0.call(data, "runs")) {
                  const _errs3 = errors;
                  if (!validate24(data.runs, { instancePath: instancePath + "/runs", parentData: data, parentDataProperty: "runs", rootData, dynamicAnchors })) {
                    vErrors = vErrors === null ? validate24.errors : vErrors.concat(validate24.errors);
                    errors = vErrors.length;
                  }
                  var valid0 = _errs3 === errors;
                } else {
                  var valid0 = true;
                }
              }
            }
          }
        } else {
          validate23.errors = [{ instancePath, schemaPath: "#/type", keyword: "type", params: { type: "object" }, message: "must be object" }];
          return false;
        }
      }
      validate23.errors = vErrors;
      return errors === 0;
    }
    validate23.evaluated = { "props": true, "dynamicProps": false, "dynamicItems": false };
    function validate29(data, { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {}) {
      let vErrors = null;
      let errors = 0;
      const evaluated0 = validate29.evaluated;
      if (evaluated0.dynamicProps) {
        evaluated0.props = void 0;
      }
      if (evaluated0.dynamicItems) {
        evaluated0.items = void 0;
      }
      if (errors === 0) {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          let missing0;
          if ((data.type === void 0 || !func0.call(data, "type")) && (missing0 = "type") || (data.level === void 0 || !func0.call(data, "level")) && (missing0 = "level") || (data.runs === void 0 || !func0.call(data, "runs")) && (missing0 = "runs")) {
            validate29.errors = [{ instancePath, schemaPath: "#/required", keyword: "required", params: { missingProperty: missing0 }, message: "must have required property '" + missing0 + "'" }];
            return false;
          } else {
            const _errs1 = errors;
            for (const key0 of Object.keys(data)) {
              if (!(key0 === "type" || key0 === "level" || key0 === "runs")) {
                validate29.errors = [{ instancePath, schemaPath: "#/additionalProperties", keyword: "additionalProperties", params: { additionalProperty: key0 }, message: "must NOT have additional properties" }];
                return false;
                break;
              }
            }
            if (_errs1 === errors) {
              if (data.type !== void 0 && func0.call(data, "type")) {
                const _errs2 = errors;
                if ("heading" !== data.type) {
                  validate29.errors = [{ instancePath: instancePath + "/type", schemaPath: "#/properties/type/const", keyword: "const", params: { allowedValue: "heading" }, message: "must be equal to constant" }];
                  return false;
                }
                var valid0 = _errs2 === errors;
              } else {
                var valid0 = true;
              }
              if (valid0) {
                if (data.level !== void 0 && func0.call(data, "level")) {
                  let data1 = data.level;
                  const _errs3 = errors;
                  if (!(typeof data1 == "number" && (!(data1 % 1) && !isNaN(data1)) && isFinite(data1))) {
                    validate29.errors = [{ instancePath: instancePath + "/level", schemaPath: "#/properties/level/type", keyword: "type", params: { type: "integer" }, message: "must be integer" }];
                    return false;
                  }
                  if (errors === _errs3) {
                    if (typeof data1 == "number" && isFinite(data1)) {
                      if (data1 > 6 || isNaN(data1)) {
                        validate29.errors = [{ instancePath: instancePath + "/level", schemaPath: "#/properties/level/maximum", keyword: "maximum", params: { comparison: "<=", limit: 6 }, message: "must be <= 6" }];
                        return false;
                      } else {
                        if (data1 < 1 || isNaN(data1)) {
                          validate29.errors = [{ instancePath: instancePath + "/level", schemaPath: "#/properties/level/minimum", keyword: "minimum", params: { comparison: ">=", limit: 1 }, message: "must be >= 1" }];
                          return false;
                        }
                      }
                    }
                  }
                  var valid0 = _errs3 === errors;
                } else {
                  var valid0 = true;
                }
                if (valid0) {
                  if (data.runs !== void 0 && func0.call(data, "runs")) {
                    const _errs5 = errors;
                    if (!validate24(data.runs, { instancePath: instancePath + "/runs", parentData: data, parentDataProperty: "runs", rootData, dynamicAnchors })) {
                      vErrors = vErrors === null ? validate24.errors : vErrors.concat(validate24.errors);
                      errors = vErrors.length;
                    }
                    var valid0 = _errs5 === errors;
                  } else {
                    var valid0 = true;
                  }
                }
              }
            }
          }
        } else {
          validate29.errors = [{ instancePath, schemaPath: "#/type", keyword: "type", params: { type: "object" }, message: "must be object" }];
          return false;
        }
      }
      validate29.errors = vErrors;
      return errors === 0;
    }
    validate29.evaluated = { "props": true, "dynamicProps": false, "dynamicItems": false };
    var wrapper0 = { validate: validate21 };
    function validate32(data, { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {}) {
      let vErrors = null;
      let errors = 0;
      const evaluated0 = validate32.evaluated;
      if (evaluated0.dynamicProps) {
        evaluated0.props = void 0;
      }
      if (evaluated0.dynamicItems) {
        evaluated0.items = void 0;
      }
      if (errors === 0) {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          let missing0;
          if ((data.type === void 0 || !func0.call(data, "type")) && (missing0 = "type") || (data.blocks === void 0 || !func0.call(data, "blocks")) && (missing0 = "blocks")) {
            validate32.errors = [{ instancePath, schemaPath: "#/required", keyword: "required", params: { missingProperty: missing0 }, message: "must have required property '" + missing0 + "'" }];
            return false;
          } else {
            const _errs1 = errors;
            for (const key0 of Object.keys(data)) {
              if (!(key0 === "type" || key0 === "blocks")) {
                validate32.errors = [{ instancePath, schemaPath: "#/additionalProperties", keyword: "additionalProperties", params: { additionalProperty: key0 }, message: "must NOT have additional properties" }];
                return false;
                break;
              }
            }
            if (_errs1 === errors) {
              if (data.type !== void 0 && func0.call(data, "type")) {
                const _errs2 = errors;
                if ("quote" !== data.type) {
                  validate32.errors = [{ instancePath: instancePath + "/type", schemaPath: "#/properties/type/const", keyword: "const", params: { allowedValue: "quote" }, message: "must be equal to constant" }];
                  return false;
                }
                var valid0 = _errs2 === errors;
              } else {
                var valid0 = true;
              }
              if (valid0) {
                if (data.blocks !== void 0 && func0.call(data, "blocks")) {
                  const _errs3 = errors;
                  if (!wrapper0.validate(data.blocks, { instancePath: instancePath + "/blocks", parentData: data, parentDataProperty: "blocks", rootData, dynamicAnchors })) {
                    vErrors = vErrors === null ? wrapper0.validate.errors : vErrors.concat(wrapper0.validate.errors);
                    errors = vErrors.length;
                  }
                  var valid0 = _errs3 === errors;
                } else {
                  var valid0 = true;
                }
              }
            }
          }
        } else {
          validate32.errors = [{ instancePath, schemaPath: "#/type", keyword: "type", params: { type: "object" }, message: "must be object" }];
          return false;
        }
      }
      validate32.errors = vErrors;
      return errors === 0;
    }
    validate32.evaluated = { "props": true, "dynamicProps": false, "dynamicItems": false };
    var schema40 = { "type": "object", "additionalProperties": false, "required": ["type", "kind", "items"], "properties": { "type": { "const": "list" }, "kind": { "enum": ["ordered", "bullet", "task"] }, "start": { "type": "integer", "minimum": 0, "maximum": 999999999 }, "items": { "type": "array", "minItems": 1, "items": { "$ref": "#/$defs/item" } } }, "allOf": [{ "if": { "properties": { "kind": { "const": "ordered" } } }, "else": { "properties": { "start": false } } }, { "if": { "properties": { "kind": { "const": "task" } } }, "then": { "properties": { "items": { "type": "array", "items": { "type": "object", "required": ["checked"] } } } }, "else": { "properties": { "items": { "type": "array", "items": { "type": "object", "properties": { "checked": false } } } } } }] };
    function validate35(data, { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {}) {
      let vErrors = null;
      let errors = 0;
      const evaluated0 = validate35.evaluated;
      if (evaluated0.dynamicProps) {
        evaluated0.props = void 0;
      }
      if (evaluated0.dynamicItems) {
        evaluated0.items = void 0;
      }
      if (errors === 0) {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          let missing0;
          if ((data.blocks === void 0 || !func0.call(data, "blocks")) && (missing0 = "blocks")) {
            validate35.errors = [{ instancePath, schemaPath: "#/required", keyword: "required", params: { missingProperty: missing0 }, message: "must have required property '" + missing0 + "'" }];
            return false;
          } else {
            const _errs1 = errors;
            for (const key0 of Object.keys(data)) {
              if (!(key0 === "blocks" || key0 === "checked")) {
                validate35.errors = [{ instancePath, schemaPath: "#/additionalProperties", keyword: "additionalProperties", params: { additionalProperty: key0 }, message: "must NOT have additional properties" }];
                return false;
                break;
              }
            }
            if (_errs1 === errors) {
              if (data.blocks !== void 0 && func0.call(data, "blocks")) {
                const _errs2 = errors;
                if (!wrapper0.validate(data.blocks, { instancePath: instancePath + "/blocks", parentData: data, parentDataProperty: "blocks", rootData, dynamicAnchors })) {
                  vErrors = vErrors === null ? wrapper0.validate.errors : vErrors.concat(wrapper0.validate.errors);
                  errors = vErrors.length;
                }
                var valid0 = _errs2 === errors;
              } else {
                var valid0 = true;
              }
              if (valid0) {
                if (data.checked !== void 0 && func0.call(data, "checked")) {
                  const _errs3 = errors;
                  if (typeof data.checked !== "boolean") {
                    validate35.errors = [{ instancePath: instancePath + "/checked", schemaPath: "#/properties/checked/type", keyword: "type", params: { type: "boolean" }, message: "must be boolean" }];
                    return false;
                  }
                  var valid0 = _errs3 === errors;
                } else {
                  var valid0 = true;
                }
              }
            }
          }
        } else {
          validate35.errors = [{ instancePath, schemaPath: "#/type", keyword: "type", params: { type: "object" }, message: "must be object" }];
          return false;
        }
      }
      validate35.errors = vErrors;
      return errors === 0;
    }
    validate35.evaluated = { "props": true, "dynamicProps": false, "dynamicItems": false };
    function validate34(data, { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {}) {
      let vErrors = null;
      let errors = 0;
      const evaluated0 = validate34.evaluated;
      if (evaluated0.dynamicProps) {
        evaluated0.props = void 0;
      }
      if (evaluated0.dynamicItems) {
        evaluated0.items = void 0;
      }
      const _errs1 = errors;
      const _errs2 = errors;
      let valid1 = true;
      const _errs3 = errors;
      if (data && typeof data == "object" && !Array.isArray(data)) {
        if (data.kind !== void 0 && func0.call(data, "kind")) {
          if ("ordered" !== data.kind) {
            const err0 = {};
            if (vErrors === null) {
              vErrors = [err0];
            } else {
              vErrors.push(err0);
            }
            errors++;
          }
        }
      }
      var _valid0 = _errs3 === errors;
      errors = _errs2;
      if (vErrors !== null) {
        if (_errs2) {
          vErrors.length = _errs2;
        } else {
          vErrors = null;
        }
      }
      if (!_valid0) {
        const _errs5 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.start !== void 0 && func0.call(data, "start")) {
            validate34.errors = [{ instancePath: instancePath + "/start", schemaPath: "#/allOf/0/else/properties/start/false schema", keyword: "false schema", params: {}, message: "boolean schema is false" }];
            return false;
          }
        }
        var _valid0 = _errs5 === errors;
        valid1 = _valid0;
        if (valid1) {
          var props0 = {};
          props0.start = true;
          props0.kind = true;
        }
      }
      if (!valid1) {
        const err1 = { instancePath, schemaPath: "#/allOf/0/if", keyword: "if", params: { failingKeyword: "else" }, message: 'must match "else" schema' };
        if (vErrors === null) {
          vErrors = [err1];
        } else {
          vErrors.push(err1);
        }
        errors++;
        validate34.errors = vErrors;
        return false;
      }
      var valid0 = _errs1 === errors;
      if (valid0) {
        const _errs6 = errors;
        const _errs7 = errors;
        let valid4 = true;
        const _errs8 = errors;
        if (data && typeof data == "object" && !Array.isArray(data)) {
          if (data.kind !== void 0 && func0.call(data, "kind")) {
            if ("task" !== data.kind) {
              const err2 = {};
              if (vErrors === null) {
                vErrors = [err2];
              } else {
                vErrors.push(err2);
              }
              errors++;
            }
          }
        }
        var _valid1 = _errs8 === errors;
        errors = _errs7;
        if (vErrors !== null) {
          if (_errs7) {
            vErrors.length = _errs7;
          } else {
            vErrors = null;
          }
        }
        let ifClause0;
        if (_valid1) {
          const _errs10 = errors;
          if (data && typeof data == "object" && !Array.isArray(data)) {
            if (data.items !== void 0 && func0.call(data, "items")) {
              let data3 = data.items;
              const _errs11 = errors;
              if (errors === _errs11) {
                if (Array.isArray(data3)) {
                  var valid7 = true;
                  const len0 = data3.length;
                  for (let i0 = 0; i0 < len0; i0++) {
                    let data4 = data3[i0];
                    const _errs13 = errors;
                    if (errors === _errs13) {
                      if (data4 && typeof data4 == "object" && !Array.isArray(data4)) {
                        let missing0;
                        if ((data4.checked === void 0 || !func0.call(data4, "checked")) && (missing0 = "checked")) {
                          validate34.errors = [{ instancePath: instancePath + "/items/" + i0, schemaPath: "#/allOf/1/then/properties/items/items/required", keyword: "required", params: { missingProperty: missing0 }, message: "must have required property '" + missing0 + "'" }];
                          return false;
                        }
                      } else {
                        validate34.errors = [{ instancePath: instancePath + "/items/" + i0, schemaPath: "#/allOf/1/then/properties/items/items/type", keyword: "type", params: { type: "object" }, message: "must be object" }];
                        return false;
                      }
                    }
                    var valid7 = _errs13 === errors;
                    if (!valid7) {
                      break;
                    }
                  }
                } else {
                  validate34.errors = [{ instancePath: instancePath + "/items", schemaPath: "#/allOf/1/then/properties/items/type", keyword: "type", params: { type: "array" }, message: "must be array" }];
                  return false;
                }
              }
            }
          }
          var _valid1 = _errs10 === errors;
          valid4 = _valid1;
          if (valid4) {
            var props1 = {};
            props1.items = true;
            props1.kind = true;
          }
          ifClause0 = "then";
        } else {
          const _errs15 = errors;
          if (data && typeof data == "object" && !Array.isArray(data)) {
            if (data.items !== void 0 && func0.call(data, "items")) {
              let data5 = data.items;
              const _errs16 = errors;
              if (errors === _errs16) {
                if (Array.isArray(data5)) {
                  var valid9 = true;
                  const len1 = data5.length;
                  for (let i1 = 0; i1 < len1; i1++) {
                    let data6 = data5[i1];
                    const _errs18 = errors;
                    if (errors === _errs18) {
                      if (data6 && typeof data6 == "object" && !Array.isArray(data6)) {
                        if (data6.checked !== void 0 && func0.call(data6, "checked")) {
                          validate34.errors = [{ instancePath: instancePath + "/items/" + i1 + "/checked", schemaPath: "#/allOf/1/else/properties/items/items/properties/checked/false schema", keyword: "false schema", params: {}, message: "boolean schema is false" }];
                          return false;
                        }
                      } else {
                        validate34.errors = [{ instancePath: instancePath + "/items/" + i1, schemaPath: "#/allOf/1/else/properties/items/items/type", keyword: "type", params: { type: "object" }, message: "must be object" }];
                        return false;
                      }
                    }
                    var valid9 = _errs18 === errors;
                    if (!valid9) {
                      break;
                    }
                  }
                } else {
                  validate34.errors = [{ instancePath: instancePath + "/items", schemaPath: "#/allOf/1/else/properties/items/type", keyword: "type", params: { type: "array" }, message: "must be array" }];
                  return false;
                }
              }
            }
          }
          var _valid1 = _errs15 === errors;
          valid4 = _valid1;
          if (valid4) {
            if (props1 !== true) {
              props1 = props1 || {};
              props1.items = true;
            }
          }
          ifClause0 = "else";
        }
        if (!valid4) {
          const err3 = { instancePath, schemaPath: "#/allOf/1/if", keyword: "if", params: { failingKeyword: ifClause0 }, message: 'must match "' + ifClause0 + '" schema' };
          if (vErrors === null) {
            vErrors = [err3];
          } else {
            vErrors.push(err3);
          }
          errors++;
          validate34.errors = vErrors;
          return false;
        }
        var valid0 = _errs6 === errors;
        if (valid0) {
          if (props0 !== true && props1 !== void 0) {
            if (props1 === true) {
              props0 = true;
            } else {
              props0 = props0 || {};
              Object.assign(props0, props1);
            }
          }
        }
      }
      if (errors === 0) {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          let missing1;
          if ((data.type === void 0 || !func0.call(data, "type")) && (missing1 = "type") || (data.kind === void 0 || !func0.call(data, "kind")) && (missing1 = "kind") || (data.items === void 0 || !func0.call(data, "items")) && (missing1 = "items")) {
            validate34.errors = [{ instancePath, schemaPath: "#/required", keyword: "required", params: { missingProperty: missing1 }, message: "must have required property '" + missing1 + "'" }];
            return false;
          } else {
            const _errs20 = errors;
            for (const key0 of Object.keys(data)) {
              if (!(key0 === "type" || key0 === "kind" || key0 === "start" || key0 === "items")) {
                validate34.errors = [{ instancePath, schemaPath: "#/additionalProperties", keyword: "additionalProperties", params: { additionalProperty: key0 }, message: "must NOT have additional properties" }];
                return false;
                break;
              }
            }
            if (_errs20 === errors) {
              if (data.type !== void 0 && func0.call(data, "type")) {
                const _errs21 = errors;
                if ("list" !== data.type) {
                  validate34.errors = [{ instancePath: instancePath + "/type", schemaPath: "#/properties/type/const", keyword: "const", params: { allowedValue: "list" }, message: "must be equal to constant" }];
                  return false;
                }
                var valid11 = _errs21 === errors;
              } else {
                var valid11 = true;
              }
              if (valid11) {
                if (data.kind !== void 0 && func0.call(data, "kind")) {
                  let data9 = data.kind;
                  const _errs22 = errors;
                  if (!(data9 === "ordered" || data9 === "bullet" || data9 === "task")) {
                    validate34.errors = [{ instancePath: instancePath + "/kind", schemaPath: "#/properties/kind/enum", keyword: "enum", params: { allowedValues: schema40.properties.kind.enum }, message: "must be equal to one of the allowed values" }];
                    return false;
                  }
                  var valid11 = _errs22 === errors;
                } else {
                  var valid11 = true;
                }
                if (valid11) {
                  if (data.start !== void 0 && func0.call(data, "start")) {
                    let data10 = data.start;
                    const _errs23 = errors;
                    if (!(typeof data10 == "number" && (!(data10 % 1) && !isNaN(data10)) && isFinite(data10))) {
                      validate34.errors = [{ instancePath: instancePath + "/start", schemaPath: "#/properties/start/type", keyword: "type", params: { type: "integer" }, message: "must be integer" }];
                      return false;
                    }
                    if (errors === _errs23) {
                      if (typeof data10 == "number" && isFinite(data10)) {
                        if (data10 > 999999999 || isNaN(data10)) {
                          validate34.errors = [{ instancePath: instancePath + "/start", schemaPath: "#/properties/start/maximum", keyword: "maximum", params: { comparison: "<=", limit: 999999999 }, message: "must be <= 999999999" }];
                          return false;
                        } else {
                          if (data10 < 0 || isNaN(data10)) {
                            validate34.errors = [{ instancePath: instancePath + "/start", schemaPath: "#/properties/start/minimum", keyword: "minimum", params: { comparison: ">=", limit: 0 }, message: "must be >= 0" }];
                            return false;
                          }
                        }
                      }
                    }
                    var valid11 = _errs23 === errors;
                  } else {
                    var valid11 = true;
                  }
                  if (valid11) {
                    if (data.items !== void 0 && func0.call(data, "items")) {
                      let data11 = data.items;
                      const _errs25 = errors;
                      if (errors === _errs25) {
                        if (Array.isArray(data11)) {
                          if (data11.length < 1) {
                            validate34.errors = [{ instancePath: instancePath + "/items", schemaPath: "#/properties/items/minItems", keyword: "minItems", params: { limit: 1 }, message: "must NOT have fewer than 1 items" }];
                            return false;
                          } else {
                            var valid12 = true;
                            const len2 = data11.length;
                            for (let i2 = 0; i2 < len2; i2++) {
                              const _errs27 = errors;
                              if (!validate35(data11[i2], { instancePath: instancePath + "/items/" + i2, parentData: data11, parentDataProperty: i2, rootData, dynamicAnchors })) {
                                vErrors = vErrors === null ? validate35.errors : vErrors.concat(validate35.errors);
                                errors = vErrors.length;
                              }
                              var valid12 = _errs27 === errors;
                              if (!valid12) {
                                break;
                              }
                            }
                          }
                        } else {
                          validate34.errors = [{ instancePath: instancePath + "/items", schemaPath: "#/properties/items/type", keyword: "type", params: { type: "array" }, message: "must be array" }];
                          return false;
                        }
                      }
                      var valid11 = _errs25 === errors;
                    } else {
                      var valid11 = true;
                    }
                  }
                }
              }
            }
          }
        } else {
          validate34.errors = [{ instancePath, schemaPath: "#/type", keyword: "type", params: { type: "object" }, message: "must be object" }];
          return false;
        }
      }
      validate34.errors = vErrors;
      return errors === 0;
    }
    validate34.evaluated = { "props": true, "dynamicProps": false, "dynamicItems": false };
    var pattern4 = new RegExp("^[A-Za-z0-9_+.-]+$", "u");
    function validate22(data, { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {}) {
      let vErrors = null;
      let errors = 0;
      const evaluated0 = validate22.evaluated;
      if (evaluated0.dynamicProps) {
        evaluated0.props = void 0;
      }
      if (evaluated0.dynamicItems) {
        evaluated0.items = void 0;
      }
      const _errs0 = errors;
      let valid0 = false;
      let passing0 = null;
      const _errs1 = errors;
      if (!validate23(data, { instancePath, parentData, parentDataProperty, rootData, dynamicAnchors })) {
        vErrors = vErrors === null ? validate23.errors : vErrors.concat(validate23.errors);
        errors = vErrors.length;
      }
      var _valid0 = _errs1 === errors;
      if (_valid0) {
        valid0 = true;
        passing0 = 0;
        var props0 = true;
      }
      const _errs2 = errors;
      if (!validate29(data, { instancePath, parentData, parentDataProperty, rootData, dynamicAnchors })) {
        vErrors = vErrors === null ? validate29.errors : vErrors.concat(validate29.errors);
        errors = vErrors.length;
      }
      var _valid0 = _errs2 === errors;
      if (_valid0 && valid0) {
        valid0 = false;
        passing0 = [passing0, 1];
      } else {
        if (_valid0) {
          valid0 = true;
          passing0 = 1;
          if (props0 !== true) {
            props0 = true;
          }
        }
        const _errs3 = errors;
        if (!validate32(data, { instancePath, parentData, parentDataProperty, rootData, dynamicAnchors })) {
          vErrors = vErrors === null ? validate32.errors : vErrors.concat(validate32.errors);
          errors = vErrors.length;
        }
        var _valid0 = _errs3 === errors;
        if (_valid0 && valid0) {
          valid0 = false;
          passing0 = [passing0, 2];
        } else {
          if (_valid0) {
            valid0 = true;
            passing0 = 2;
            if (props0 !== true) {
              props0 = true;
            }
          }
          const _errs4 = errors;
          if (!validate34(data, { instancePath, parentData, parentDataProperty, rootData, dynamicAnchors })) {
            vErrors = vErrors === null ? validate34.errors : vErrors.concat(validate34.errors);
            errors = vErrors.length;
          }
          var _valid0 = _errs4 === errors;
          if (_valid0 && valid0) {
            valid0 = false;
            passing0 = [passing0, 3];
          } else {
            if (_valid0) {
              valid0 = true;
              passing0 = 3;
              if (props0 !== true) {
                props0 = true;
              }
            }
            const _errs5 = errors;
            const _errs6 = errors;
            if (errors === _errs6) {
              if (data && typeof data == "object" && !Array.isArray(data)) {
                let missing0;
                if ((data.type === void 0 || !func0.call(data, "type")) && (missing0 = "type") || (data.text === void 0 || !func0.call(data, "text")) && (missing0 = "text")) {
                  const err0 = { instancePath, schemaPath: "#/$defs/codeBlock/required", keyword: "required", params: { missingProperty: missing0 }, message: "must have required property '" + missing0 + "'" };
                  if (vErrors === null) {
                    vErrors = [err0];
                  } else {
                    vErrors.push(err0);
                  }
                  errors++;
                } else {
                  const _errs8 = errors;
                  for (const key0 of Object.keys(data)) {
                    if (!(key0 === "type" || key0 === "text" || key0 === "language")) {
                      const err1 = { instancePath, schemaPath: "#/$defs/codeBlock/additionalProperties", keyword: "additionalProperties", params: { additionalProperty: key0 }, message: "must NOT have additional properties" };
                      if (vErrors === null) {
                        vErrors = [err1];
                      } else {
                        vErrors.push(err1);
                      }
                      errors++;
                      break;
                    }
                  }
                  if (_errs8 === errors) {
                    if (data.type !== void 0 && func0.call(data, "type")) {
                      const _errs9 = errors;
                      if ("codeBlock" !== data.type) {
                        const err2 = { instancePath: instancePath + "/type", schemaPath: "#/$defs/codeBlock/properties/type/const", keyword: "const", params: { allowedValue: "codeBlock" }, message: "must be equal to constant" };
                        if (vErrors === null) {
                          vErrors = [err2];
                        } else {
                          vErrors.push(err2);
                        }
                        errors++;
                      }
                      var valid2 = _errs9 === errors;
                    } else {
                      var valid2 = true;
                    }
                    if (valid2) {
                      if (data.text !== void 0 && func0.call(data, "text")) {
                        const _errs10 = errors;
                        if (typeof data.text !== "string") {
                          const err3 = { instancePath: instancePath + "/text", schemaPath: "#/$defs/codeBlock/properties/text/type", keyword: "type", params: { type: "string" }, message: "must be string" };
                          if (vErrors === null) {
                            vErrors = [err3];
                          } else {
                            vErrors.push(err3);
                          }
                          errors++;
                        }
                        var valid2 = _errs10 === errors;
                      } else {
                        var valid2 = true;
                      }
                      if (valid2) {
                        if (data.language !== void 0 && func0.call(data, "language")) {
                          let data2 = data.language;
                          const _errs12 = errors;
                          if (errors === _errs12) {
                            if (typeof data2 === "string") {
                              if (!pattern4.test(data2)) {
                                const err4 = { instancePath: instancePath + "/language", schemaPath: "#/$defs/codeBlock/properties/language/pattern", keyword: "pattern", params: { pattern: "^[A-Za-z0-9_+.-]+$" }, message: 'must match pattern "^[A-Za-z0-9_+.-]+$"' };
                                if (vErrors === null) {
                                  vErrors = [err4];
                                } else {
                                  vErrors.push(err4);
                                }
                                errors++;
                              }
                            } else {
                              const err5 = { instancePath: instancePath + "/language", schemaPath: "#/$defs/codeBlock/properties/language/type", keyword: "type", params: { type: "string" }, message: "must be string" };
                              if (vErrors === null) {
                                vErrors = [err5];
                              } else {
                                vErrors.push(err5);
                              }
                              errors++;
                            }
                          }
                          var valid2 = _errs12 === errors;
                        } else {
                          var valid2 = true;
                        }
                      }
                    }
                  }
                }
              } else {
                const err6 = { instancePath, schemaPath: "#/$defs/codeBlock/type", keyword: "type", params: { type: "object" }, message: "must be object" };
                if (vErrors === null) {
                  vErrors = [err6];
                } else {
                  vErrors.push(err6);
                }
                errors++;
              }
            }
            var _valid0 = _errs5 === errors;
            if (_valid0 && valid0) {
              valid0 = false;
              passing0 = [passing0, 4];
            } else {
              if (_valid0) {
                valid0 = true;
                passing0 = 4;
                if (props0 !== true) {
                  props0 = true;
                }
              }
              const _errs14 = errors;
              const _errs15 = errors;
              if (errors === _errs15) {
                if (data && typeof data == "object" && !Array.isArray(data)) {
                  let missing1;
                  if ((data.type === void 0 || !func0.call(data, "type")) && (missing1 = "type") || (data.attachmentId === void 0 || !func0.call(data, "attachmentId")) && (missing1 = "attachmentId") || (data.label === void 0 || !func0.call(data, "label")) && (missing1 = "label")) {
                    const err7 = { instancePath, schemaPath: "#/$defs/attachment/required", keyword: "required", params: { missingProperty: missing1 }, message: "must have required property '" + missing1 + "'" };
                    if (vErrors === null) {
                      vErrors = [err7];
                    } else {
                      vErrors.push(err7);
                    }
                    errors++;
                  } else {
                    const _errs17 = errors;
                    for (const key1 of Object.keys(data)) {
                      if (!(key1 === "type" || key1 === "attachmentId" || key1 === "label")) {
                        const err8 = { instancePath, schemaPath: "#/$defs/attachment/additionalProperties", keyword: "additionalProperties", params: { additionalProperty: key1 }, message: "must NOT have additional properties" };
                        if (vErrors === null) {
                          vErrors = [err8];
                        } else {
                          vErrors.push(err8);
                        }
                        errors++;
                        break;
                      }
                    }
                    if (_errs17 === errors) {
                      if (data.type !== void 0 && func0.call(data, "type")) {
                        const _errs18 = errors;
                        if ("attachment" !== data.type) {
                          const err9 = { instancePath: instancePath + "/type", schemaPath: "#/$defs/attachment/properties/type/const", keyword: "const", params: { allowedValue: "attachment" }, message: "must be equal to constant" };
                          if (vErrors === null) {
                            vErrors = [err9];
                          } else {
                            vErrors.push(err9);
                          }
                          errors++;
                        }
                        var valid4 = _errs18 === errors;
                      } else {
                        var valid4 = true;
                      }
                      if (valid4) {
                        if (data.attachmentId !== void 0 && func0.call(data, "attachmentId")) {
                          let data4 = data.attachmentId;
                          const _errs19 = errors;
                          if (errors === _errs19) {
                            if (typeof data4 === "string") {
                              if (func81(data4) < 1) {
                                const err10 = { instancePath: instancePath + "/attachmentId", schemaPath: "#/$defs/attachment/properties/attachmentId/minLength", keyword: "minLength", params: { limit: 1 }, message: "must NOT have fewer than 1 characters" };
                                if (vErrors === null) {
                                  vErrors = [err10];
                                } else {
                                  vErrors.push(err10);
                                }
                                errors++;
                              }
                            } else {
                              const err11 = { instancePath: instancePath + "/attachmentId", schemaPath: "#/$defs/attachment/properties/attachmentId/type", keyword: "type", params: { type: "string" }, message: "must be string" };
                              if (vErrors === null) {
                                vErrors = [err11];
                              } else {
                                vErrors.push(err11);
                              }
                              errors++;
                            }
                          }
                          var valid4 = _errs19 === errors;
                        } else {
                          var valid4 = true;
                        }
                        if (valid4) {
                          if (data.label !== void 0 && func0.call(data, "label")) {
                            const _errs21 = errors;
                            if (typeof data.label !== "string") {
                              const err12 = { instancePath: instancePath + "/label", schemaPath: "#/$defs/attachment/properties/label/type", keyword: "type", params: { type: "string" }, message: "must be string" };
                              if (vErrors === null) {
                                vErrors = [err12];
                              } else {
                                vErrors.push(err12);
                              }
                              errors++;
                            }
                            var valid4 = _errs21 === errors;
                          } else {
                            var valid4 = true;
                          }
                        }
                      }
                    }
                  }
                } else {
                  const err13 = { instancePath, schemaPath: "#/$defs/attachment/type", keyword: "type", params: { type: "object" }, message: "must be object" };
                  if (vErrors === null) {
                    vErrors = [err13];
                  } else {
                    vErrors.push(err13);
                  }
                  errors++;
                }
              }
              var _valid0 = _errs14 === errors;
              if (_valid0 && valid0) {
                valid0 = false;
                passing0 = [passing0, 5];
              } else {
                if (_valid0) {
                  valid0 = true;
                  passing0 = 5;
                  if (props0 !== true) {
                    props0 = true;
                  }
                }
              }
            }
          }
        }
      }
      if (!valid0) {
        const err14 = { instancePath, schemaPath: "#/oneOf", keyword: "oneOf", params: { passingSchemas: passing0 }, message: "must match exactly one schema in oneOf" };
        if (vErrors === null) {
          vErrors = [err14];
        } else {
          vErrors.push(err14);
        }
        errors++;
        validate22.errors = vErrors;
        return false;
      } else {
        errors = _errs0;
        if (vErrors !== null) {
          if (_errs0) {
            vErrors.length = _errs0;
          } else {
            vErrors = null;
          }
        }
      }
      validate22.errors = vErrors;
      evaluated0.props = props0;
      return errors === 0;
    }
    validate22.evaluated = { "dynamicProps": true, "dynamicItems": false };
    function validate21(data, { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {}) {
      let vErrors = null;
      let errors = 0;
      const evaluated0 = validate21.evaluated;
      if (evaluated0.dynamicProps) {
        evaluated0.props = void 0;
      }
      if (evaluated0.dynamicItems) {
        evaluated0.items = void 0;
      }
      if (errors === 0) {
        if (Array.isArray(data)) {
          if (data.length < 1) {
            validate21.errors = [{ instancePath, schemaPath: "#/minItems", keyword: "minItems", params: { limit: 1 }, message: "must NOT have fewer than 1 items" }];
            return false;
          } else {
            var valid0 = true;
            const len0 = data.length;
            for (let i0 = 0; i0 < len0; i0++) {
              const _errs1 = errors;
              if (!validate22(data[i0], { instancePath: instancePath + "/" + i0, parentData: data, parentDataProperty: i0, rootData, dynamicAnchors })) {
                vErrors = vErrors === null ? validate22.errors : vErrors.concat(validate22.errors);
                errors = vErrors.length;
              }
              var valid0 = _errs1 === errors;
              if (!valid0) {
                break;
              }
            }
          }
        } else {
          validate21.errors = [{ instancePath, schemaPath: "#/type", keyword: "type", params: { type: "array" }, message: "must be array" }];
          return false;
        }
      }
      validate21.errors = vErrors;
      return errors === 0;
    }
    validate21.evaluated = { "items": true, "dynamicProps": false, "dynamicItems": false };
    function validate20(data, { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {}) {
      ;
      let vErrors = null;
      let errors = 0;
      const evaluated0 = validate20.evaluated;
      if (evaluated0.dynamicProps) {
        evaluated0.props = void 0;
      }
      if (evaluated0.dynamicItems) {
        evaluated0.items = void 0;
      }
      if (errors === 0) {
        if (data && typeof data == "object" && !Array.isArray(data)) {
          let missing0;
          if ((data.format === void 0 || !func0.call(data, "format")) && (missing0 = "format") || (data.version === void 0 || !func0.call(data, "version")) && (missing0 = "version") || (data.blocks === void 0 || !func0.call(data, "blocks")) && (missing0 = "blocks")) {
            validate20.errors = [{ instancePath, schemaPath: "#/required", keyword: "required", params: { missingProperty: missing0 }, message: "must have required property '" + missing0 + "'" }];
            return false;
          } else {
            const _errs1 = errors;
            for (const key0 of Object.keys(data)) {
              if (!(key0 === "format" || key0 === "version" || key0 === "blocks")) {
                validate20.errors = [{ instancePath, schemaPath: "#/additionalProperties", keyword: "additionalProperties", params: { additionalProperty: key0 }, message: "must NOT have additional properties" }];
                return false;
                break;
              }
            }
            if (_errs1 === errors) {
              if (data.format !== void 0 && func0.call(data, "format")) {
                const _errs2 = errors;
                if ("arbor.rich-text" !== data.format) {
                  validate20.errors = [{ instancePath: instancePath + "/format", schemaPath: "#/properties/format/const", keyword: "const", params: { allowedValue: "arbor.rich-text" }, message: "must be equal to constant" }];
                  return false;
                }
                var valid0 = _errs2 === errors;
              } else {
                var valid0 = true;
              }
              if (valid0) {
                if (data.version !== void 0 && func0.call(data, "version")) {
                  const _errs3 = errors;
                  if (1 !== data.version) {
                    validate20.errors = [{ instancePath: instancePath + "/version", schemaPath: "#/properties/version/const", keyword: "const", params: { allowedValue: 1 }, message: "must be equal to constant" }];
                    return false;
                  }
                  var valid0 = _errs3 === errors;
                } else {
                  var valid0 = true;
                }
                if (valid0) {
                  if (data.blocks !== void 0 && func0.call(data, "blocks")) {
                    const _errs4 = errors;
                    if (!validate21(data.blocks, { instancePath: instancePath + "/blocks", parentData: data, parentDataProperty: "blocks", rootData, dynamicAnchors })) {
                      vErrors = vErrors === null ? validate21.errors : vErrors.concat(validate21.errors);
                      errors = vErrors.length;
                    }
                    var valid0 = _errs4 === errors;
                  } else {
                    var valid0 = true;
                  }
                }
              }
            }
          }
        } else {
          validate20.errors = [{ instancePath, schemaPath: "#/type", keyword: "type", params: { type: "object" }, message: "must be object" }];
          return false;
        }
      }
      validate20.errors = vErrors;
      return errors === 0;
    }
    validate20.evaluated = { "props": true, "dynamicProps": false, "dynamicItems": false };
  }
});

// ../../website/app/markdown.js
var require_markdown = __commonJS({
  "../../website/app/markdown.js"(exports, module) {
    (function attachArborMarkdown(root2, factory) {
      const api = factory();
      if (typeof module === "object" && module.exports) module.exports = api;
      else root2.ArborMarkdown = api;
    })(globalThis, function createArborMarkdown() {
      function escapeHTML(value) {
        return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\"/g, "&quot;").replace(/'/g, "&#39;");
      }
      function safeMarkdownHref(value) {
        const href = String(value || "").trim();
        if (!href || /[\\\u0000-\u0020\u007f]/.test(href) || href.startsWith("//")) return null;
        if (/^(?:https?:|mailto:|tel:)/i.test(href)) return href;
        if (/^[a-z][a-z\d+.-]*:/i.test(href)) return null;
        return href;
      }
      function escapedAt(source, index) {
        let backslashes = 0;
        for (let cursor = index - 1; cursor >= 0 && source[cursor] === "\\"; cursor--) backslashes++;
        return backslashes % 2 === 1;
      }
      function parseMarkdownLinkAt(source, start) {
        let labelDepth = 0;
        let labelEnd = -1;
        for (let cursor = start + 1; cursor < source.length; cursor++) {
          if (source[cursor] === "\\") {
            cursor++;
            continue;
          }
          if (source[cursor] === "\n") return null;
          if (source[cursor] === "[") labelDepth++;
          else if (source[cursor] === "]") {
            if (labelDepth === 0) {
              labelEnd = cursor;
              break;
            }
            labelDepth--;
          }
        }
        if (labelEnd < 0 || source[labelEnd + 1] !== "(") return null;
        let destinationDepth = 0;
        let destinationEnd = -1;
        for (let cursor = labelEnd + 2; cursor < source.length; cursor++) {
          if (source[cursor] === "\\") {
            cursor++;
            continue;
          }
          if (source[cursor] === "\n") return null;
          if (source[cursor] === "(") destinationDepth++;
          else if (source[cursor] === ")") {
            if (destinationDepth === 0) {
              destinationEnd = cursor;
              break;
            }
            destinationDepth--;
          }
        }
        if (destinationEnd < 0) return null;
        const inside = source.slice(labelEnd + 2, destinationEnd).trim();
        let destinationSource = inside;
        let titleSource = "";
        let href = inside;
        if (inside.startsWith("<")) {
          const angle = inside.match(/^(<[^<>]*>)(?:\s+(?:"[^"\n]*"|'[^'\n]*'|\([^()\n]*\)))?$/);
          if (!angle) return null;
          destinationSource = angle[1];
          titleSource = inside.slice(destinationSource.length).trim();
          href = destinationSource.slice(1, -1);
        } else {
          const title = inside.match(/^(\S+)\s+(?:"[^"\n]*"|'[^'\n]*'|\([^()\n]*\))$/);
          if (title) {
            destinationSource = title[1];
            titleSource = inside.slice(destinationSource.length).trim();
            href = destinationSource;
          } else if (/\s/.test(inside)) return null;
        }
        href = href.replace(/\\([\\()[\]{}<>])/g, "$1");
        return {
          end: destinationEnd + 1,
          label: source.slice(start + 1, labelEnd),
          href,
          destinationSource,
          titleSource,
          raw: source.slice(start, destinationEnd + 1)
        };
      }
      const RICH_FOOTER = "<!-- arbor-format:1 -->";
      const RICH_FONT_FOOTER = "<!-- arbor-format:2 -->";
      const AVERIA_FONT_VARIANTS = Object.freeze({
        "averia-light": "Light",
        averia: "Regular",
        "averia-bold": "Bold",
        "averia-light-italic": "Light Italic",
        "averia-italic": "Italic",
        "averia-bold-italic": "Bold Italic"
      });
      const RICH_COLORS = ["yellow", "green", "blue", "pink"];
      function richMarkDelimiters(tag, color2, font) {
        if (tag === "U") return ["<u>", "</u>"];
        if (tag === "MARK" && RICH_COLORS.includes(color2)) return ['<mark data-arbor-color="' + color2 + '">', "</mark>"];
        if (tag === "SPAN" && Object.hasOwn(AVERIA_FONT_VARIANTS, font)) {
          return ['<span data-arbor-font="' + font + '">', "</span>"];
        }
        return null;
      }
      function markdownFence(prefix, line) {
        const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
        if (!match) return prefix;
        if (!prefix) return match[1];
        return match[1][0] === prefix[0] && match[1].length >= prefix.length && !match[2].trim() ? "" : prefix;
      }
      function splitRichMarkdown(raw) {
        const source = String(raw || "");
        const lastLine = source.endsWith("\n") ? source.slice(0, source.endsWith("\r\n") ? -2 : -1) : source;
        if (!lastLine.endsWith(RICH_FOOTER) && !lastLine.endsWith(RICH_FONT_FOOTER)) return { body: source, footer: "" };
        const suffix = /(?:^|\r?\n)<!-- arbor-format:[12] -->(?:\r?\n)?$/.exec(source);
        if (!suffix) return { body: source, footer: "" };
        const body = source.slice(0, suffix.index);
        let fence = "";
        for (const line of body.split(/\r?\n/)) {
          if (!fence && /^<!-- arbor-format:/.test(line)) return { body: source, footer: "" };
          fence = markdownFence(fence, line);
        }
        if (fence) return { body: source, footer: "" };
        return { body, footer: suffix[0] };
      }
      const richInlineTags = /<\/?u>|<mark data-arbor-color="(?:yellow|green|blue|pink)">|<\/mark>/g;
      const richInlineTagsWithFonts = new RegExp(
        richInlineTags.source + '|<span data-arbor-font="(?:' + Object.keys(AVERIA_FONT_VARIANTS).join("|") + ')">|</span>',
        "g"
      );
      function richPreviewText(raw) {
        const { body, footer } = splitRichMarkdown(raw);
        if (!footer) return body;
        const tags = footer.includes(RICH_FONT_FOOTER) ? richInlineTagsWithFonts : richInlineTags;
        return body.replace(tags, "");
      }
      function renderRichInline(source, hold, allowFonts) {
        const tags = allowFonts ? richInlineTagsWithFonts : richInlineTags;
        const stack = [];
        const replacements = [];
        for (const match of source.matchAll(tags)) {
          if (escapedAt(source, match.index)) continue;
          const tag = match[0];
          if (tag[1] !== "/") {
            stack.push(match);
            continue;
          }
          const openerTag = tag === "</u>" ? "<u>" : "<" + tag.slice(2, -1) + " ";
          if (!stack.length || !stack[stack.length - 1][0].startsWith(openerTag)) return source;
          const opener = stack.pop();
          if (opener.index + opener[0].length === match.index) continue;
          replacements.push(opener, match);
        }
        if (stack.length || !replacements.length) return source;
        let result = "", offset = 0;
        for (const match of replacements.sort((left, right) => left.index - right.index)) {
          result += source.slice(offset, match.index) + hold(match[0]);
          offset = match.index + match[0].length;
        }
        return result + source.slice(offset);
      }
      function inlineHTML(raw, allowLinks = true, context = null, rich = false) {
        const root2 = !context;
        if (!context) {
          const source2 = String(raw || "");
          let prefix = "\0ARBOR_MARKDOWN_" + Math.random().toString(36).slice(2) + "_";
          while (source2.includes(prefix)) prefix += "X";
          context = { prefix, tokens: [] };
        }
        const hold = function(html3) {
          const token = context.prefix + context.tokens.length + "\0";
          context.tokens.push(html3);
          return token;
        };
        let source = String(raw || "").replace(/`([^`]+)`/g, function(_, value) {
          return hold("<code>" + escapeHTML(value) + "</code>");
        });
        if (allowLinks) {
          let rendered = "";
          for (let index = 0; index < source.length; ) {
            if (source[index] === "\\" && index + 1 < source.length) {
              rendered += source.slice(index, index + 2);
              index += 2;
              continue;
            }
            const imageMarker = index > 0 && source[index - 1] === "!" && !escapedAt(source, index - 1);
            if (source[index] === "[" && !imageMarker && !escapedAt(source, index)) {
              const link2 = parseMarkdownLinkAt(source, index);
              if (link2) {
                const href = safeMarkdownHref(link2.href);
                if (href) {
                  const titleValue = link2.titleSource ? link2.titleSource.replace(/^(?:"([\s\S]*)"|'([\s\S]*)'|\(([\s\S]*)\))$/, "$1$2$3") : "";
                  const titleAttribute = link2.titleSource ? ' title="' + escapeHTML(titleValue) + '" data-markdown-title-source="' + escapeHTML(link2.titleSource) + '"' : "";
                  const anchor = '<a href="' + escapeHTML(href) + '" target="_blank" rel="noopener noreferrer" contenteditable="false" data-markdown-destination="' + escapeHTML(link2.destinationSource) + '"' + titleAttribute + ">" + inlineHTML(link2.label, false, context, rich) + "</a>";
                  rendered += hold(anchor);
                } else rendered += hold(escapeHTML(link2.raw));
                index = link2.end;
                continue;
              }
            }
            rendered += source[index++];
          }
          source = rendered;
        }
        if (rich) source = renderRichInline(source, hold, rich.includes(RICH_FONT_FOOTER));
        let html2 = escapeHTML(source).replace(/\*\*\*([^*]+)\*\*\*/g, "<strong><em>$1</em></strong>").replace(/\*\*((?:[^*]|\*(?!\*)[^*]+\*)+)\*\*/g, "<strong>$1</strong>").replace(/~~([^~]+)~~/g, "<s>$1</s>").replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>");
        if (!root2) return html2;
        function restore(value, depth = 0) {
          if (depth > context.tokens.length) return value;
          const pattern = new RegExp(context.prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(\\d+)\\u0000", "g");
          return value.replace(pattern, function(_, index) {
            const replacement = context.tokens[Number(index)];
            return replacement == null ? "" : restore(replacement, depth + 1);
          });
        }
        return restore(html2);
      }
      function parseMarkdownListItem(line) {
        const match = String(line || "").match(/^([ \t]*)(?:([-*+])[ \t]+\[([ xX])\](?:[ \t]+(.*))?|([-*+])(?:[ \t]+(.*))?|([0-9]+)([.)])(?:[ \t]+(.*))?)$/);
        if (!match) return null;
        if (match[2]) return { indentation: match[1], marker: match[2], checklist: true, checked: match[3].toLowerCase() === "x", content: match[4] || "", number: 0, ordered: false };
        if (match[5]) return { indentation: match[1], marker: match[5], checklist: false, content: match[6] || "", number: 0, ordered: false };
        const number = Number(match[7]);
        const item = { indentation: match[1], marker: "", checklist: false, content: match[9] || "", number, delimiter: match[8], ordered: true };
        if (String(number) !== match[7]) item.numberSpelling = match[7];
        return item;
      }
      function splitMarkdownDocument(raw) {
        const lines = String(raw || "").split(/\r?\n/);
        let titleIndex = -1;
        for (let index = 0; index < lines.length; index += 1) {
          if (lines[index].replace(/^#+\s*/, "").trim()) {
            titleIndex = index;
            break;
          }
        }
        if (titleIndex < 0) return { title: "", body: "" };
        return {
          title: lines[titleIndex],
          body: lines.slice(titleIndex + 1).join("\n").replace(/^\n/, "")
        };
      }
      function markdownHTML(raw, allowRich = true) {
        const document2 = allowRich ? splitRichMarkdown(raw) : { body: String(raw || ""), footer: "" };
        const source = document2.body.replace(/\r/g, "");
        const lineHTML = (line) => inlineHTML(line, true, null, document2.footer);
        if (!source) return "";
        const lines = source.split("\n");
        const blocks = [];
        let fence = "";
        let index = 0;
        while (index < lines.length) {
          if (document2.footer && (fence || markdownFence("", lines[index]))) {
            const code2 = [];
            do {
              const line = lines[index++];
              code2.push(escapeHTML(line));
              fence = markdownFence(fence, line);
            } while (fence && index < lines.length);
            blocks.push("<p>" + code2.join("<br>") + "</p>");
            continue;
          }
          if (!lines[index].trim()) {
            const start = index;
            while (index < lines.length && !lines[index].trim()) index += 1;
            const blankLineCount = index - start;
            const hasPreviousBlock = blocks.length > 0;
            const hasNextBlock = index < lines.length;
            let emptyParagraphCount;
            if (hasPreviousBlock && hasNextBlock) emptyParagraphCount = Math.floor(Math.max(0, blankLineCount - 1) / 2);
            else if (hasPreviousBlock || hasNextBlock) emptyParagraphCount = Math.floor(blankLineCount / 2);
            else emptyParagraphCount = Math.ceil(blankLineCount / 2);
            for (let emptyIndex = 0; emptyIndex < emptyParagraphCount; emptyIndex += 1) blocks.push("<p><br></p>");
            continue;
          }
          const heading2 = lines[index].match(/^(#{1,3})\s+(.*)$/);
          if (heading2) {
            const tag = heading2[1].length === 1 ? "h1" : heading2[1].length === 2 ? "h2" : "h3";
            blocks.push("<" + tag + ">" + (lineHTML(heading2[2]) || "<br>") + "</" + tag + ">");
            index += 1;
            continue;
          }
          const first = parseMarkdownListItem(lines[index]);
          if (first) {
            const tag = first.ordered ? "ol" : "ul";
            const afterBlank = index > 0 && !lines[index - 1].trim();
            const previous = parseMarkdownListItem(lines[index - (afterBlank ? 2 : 1)]);
            const continues = previous && previous.indentation !== first.indentation && previous.ordered === first.ordered && previous.marker === first.marker && previous.delimiter === first.delimiter && previous.checklist === first.checklist;
            const items = [];
            while (index < lines.length) {
              const item = parseMarkdownListItem(lines[index]);
              if (!item || item.ordered !== first.ordered || item.indentation !== first.indentation || item.marker !== first.marker || item.delimiter !== first.delimiter) break;
              const itemIndentation = item.indentation || "";
              const itemIndentLevel = Math.ceil(itemIndentation.length / 2);
              const itemAttributes = ' data-indent="' + escapeHTML(itemIndentation) + '" data-indent-level="' + itemIndentLevel + '"' + (itemIndentLevel ? ' style="margin-left: ' + itemIndentLevel * 1.35 + 'em"' : "");
              if (item.checklist) items.push("<li" + itemAttributes + '><input type="checkbox" ' + (item.checked ? "checked " : "") + 'contenteditable="false" aria-label="Checklist item"><span>' + (lineHTML(item.content) || "<br>") + "</span></li>");
              else items.push("<li" + (item.ordered ? ' data-number="' + (item.numberSpelling || item.number) + '"' : "") + itemAttributes + ">" + (lineHTML(item.content) || "<br>") + "</li>");
              index += 1;
            }
            const level = Math.ceil(first.indentation.length / 2);
            const attrs = (first.checklist ? ' data-checklist="true"' : "") + (!first.ordered ? ' data-marker="' + escapeHTML(first.marker) + '"' : ' start="' + (first.numberSpelling ? first.numberSpelling.replace(/^0+(?=\d)/, "") : first.number) + '" data-delimiter="' + escapeHTML(first.delimiter) + '"') + (first.indentation ? ' data-indent="' + escapeHTML(first.indentation) + '"' : "") + ' data-indent-level="' + level + '"';
            const continuation = continues ? ' data-list-continuation="' + (afterBlank ? "block" : "line") + '"' : "";
            blocks.push("<" + tag + attrs + continuation + ">" + items.join("") + "</" + tag + ">");
            continue;
          }
          if (/^>\s?/.test(lines[index])) {
            const quoted = [];
            while (index < lines.length && /^>\s?/.test(lines[index])) quoted.push(lines[index++].replace(/^>\s?/, ""));
            blocks.push("<blockquote><p>" + (quoted.map(lineHTML).join("<br>") || "<br>") + "</p></blockquote>");
            continue;
          }
          const paragraph2 = [];
          while (index < lines.length && lines[index].trim() && !/^(?:#{1,3}\s+|>\s?)/.test(lines[index]) && !parseMarkdownListItem(lines[index]) && (!document2.footer || !markdownFence("", lines[index]))) paragraph2.push(lines[index++]);
          blocks.push("<p>" + paragraph2.map(lineHTML).join("<br>") + "</p>");
        }
        return blocks.join("");
      }
      function serializeMarkdownList(list3) {
        const tagName = String(list3.tagName || "").toUpperCase();
        const items = Array.isArray(list3.items) ? list3.items : [];
        const rawStart = list3.start == null || list3.start === "" ? 1 : Number(list3.start);
        const start = Number.isFinite(rawStart) ? rawStart : 1;
        return items.map(function(item, itemIndex) {
          const indentation = item.indentation != null ? item.indentation : list3.indentation || "";
          const content = String(item.content || "").replace(/\n/g, " ").trim();
          if (item.checkbox) return indentation + (list3.marker || "-") + " [" + (item.checked ? "x" : " ") + "]" + (content ? " " + content : "");
          if (tagName === "OL") {
            let number = start + itemIndex;
            if (item.number != null && item.number !== "") {
              number = /^[0-9]+$/.test(String(item.number)) ? item.number : Number(item.number);
            } else if (!Number.isSafeInteger(rawStart) && /^[0-9]+$/.test(String(list3.start))) {
              number = BigInt(list3.start) + BigInt(itemIndex);
            }
            return indentation + number + (list3.delimiter || ".") + (content ? " " + content : "");
          }
          return indentation + (list3.marker || "-") + (content ? " " + content : "");
        }).join("\n");
      }
      return Object.freeze({ parseMarkdownListItem, splitMarkdownDocument, markdownHTML, serializeMarkdownList, safeMarkdownHref, richMarkDelimiters, splitRichMarkdown, markdownFence, richPreviewText, RICH_FOOTER, RICH_FONT_FOOTER, AVERIA_FONT_VARIANTS });
    });
  }
});

// ../../website/app/filing-handoff.mjs
var uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
var zone = { zoneName: "ArborRichDocuments-v1" };
var type = "ArborMetadataState";
var key = (id) => "filing-v1-" + id;
var terminal = /* @__PURE__ */ new Set(["filed", "abstained", "cancelled"]);
var writable = (job) => job.state === "pending" || job.state === "claimed";
var origins = /* @__PURE__ */ new Set(["authored", "capture"]);
var digest = /^[a-f0-9]{64}$/;
var requireValid = (ok2) => {
  if (!ok2) throw Error("Unverified automatic filing request");
};
function operation(job, tag) {
  return { operationType: tag ? "update" : "create", record: {
    recordName: key(job.id),
    recordType: type,
    ...tag ? { recordChangeTag: tag } : {},
    fields: { payloadJSON: { type: "STRING", isEncrypted: true, value: JSON.stringify(job) } }
  } };
}
function creationRequest(id, source, options, now = Date.now()) {
  if (!options) return null;
  const { origin, owner } = options;
  requireValid(uuid.test(id) && uuid.test(owner) && origins.has(origin) && digest.test(source));
  return operation({ version: 1, id, source, revision: "", origin, state: "pending", owner, until: now + 3e4 });
}
function readRequest(row, owner) {
  const field2 = row?.fields?.payloadJSON, z = row?.zoneID;
  requireValid(row?.recordType === type && row.recordChangeTag && !row.deleted && !row.serverErrorCode && !row.share && !row.parent && !row.shareInfo && (!z || z.zoneName === zone.zoneName && [z.ownerName, z.ownerRecordName].every((n) => !n || n === owner || n === "_defaultOwner")) && typeof field2?.value === "string" && field2.value.length < 4096 && field2.isEncrypted !== false);
  const j = JSON.parse(field2.value);
  requireValid(j?.version === 1 && uuid.test(j.id) && row.recordName === key(j.id) && uuid.test(j.owner) && digest.test(j.source) && origins.has(j.origin) && typeof j.revision === "string" && (j.state === "pending" || j.revision || j.state === "cancelled") && Number.isSafeInteger(j.until) && (writable(j) ? j.until > 0 : terminal.has(j.state) && j.until === 0));
  return j;
}
function revisedRequest(row, account, previous, source, options, now = Date.now()) {
  let job;
  try {
    job = readRequest(row, account);
  } catch {
    return null;
  }
  if (!writable(job) || job.id !== previous.id || job.source !== previous.bodyFingerprint || job.revision && job.revision !== previous.revision) return null;
  const next = options?.owner === job.owner && options?.origin === job.origin && digest.test(source) ? { ...job, state: "pending", revision: "", source, until: now + 3e4 } : { ...job, state: "cancelled", until: 0 };
  return operation(next, row.recordChangeTag);
}

// ../../website/app/cloudkit-share-reader.mjs
var containerIdentifier = "iCloud.com.noahveenstra.arbor";
var maxAssetBytes = 32 * 1024 * 1024;
function cloudKitAssetURL(input) {
  let url;
  try {
    url = new URL(input);
  } catch {
    throw new Error("The snapshot asset could not be read.");
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port || !url.hostname.endsWith(".icloud-content.com")) {
    throw new Error("The snapshot asset has an unexpected download host.");
  }
  return url;
}

// ../../website/app/request-counter.mjs
var families = Object.freeze([
  "legacy-delta",
  "rich-delta",
  "open-note",
  "storage-private",
  "storage-shared",
  "settings-identity",
  "history-repair",
  "attachments",
  "save-filing",
  "other"
]);
var knownZones = /* @__PURE__ */ new Set([
  "ArborNotes",
  "ArborRichDocuments-v1",
  "ArborAttachmentOriginals-v1",
  "ArborCollaborativeNotes-v1",
  "ArborSharedPlacementsV1",
  "ArborManualNoteOrderV1",
  "ArborFilingPreferencesV1",
  "ArborFilingProvenanceV1",
  "ArborNoteVersionsV1",
  "ArborMetadataV1",
  "ArborNoteViews-v1",
  "com.apple.coredata.cloudkit.zone"
]);
var settingsZones = /* @__PURE__ */ new Set([
  "ArborSharedPlacementsV1",
  "ArborManualNoteOrderV1",
  "ArborFilingPreferencesV1",
  "ArborMetadataV1"
]);
var attachmentZones = /* @__PURE__ */ new Set([
  "ArborAttachmentOriginals-v1",
  "ArborNoteViews-v1"
]);
function familyName(value) {
  return families.includes(value) ? value : "other";
}
function operationOf(pathname) {
  const parts = String(pathname || "").split("/").filter(Boolean);
  const database = parts.indexOf("database");
  if (database < 0 || parts.length < database + 5) return { scope: "", operation: "" };
  const scope = parts[database + 4] || "";
  const operation2 = parts.slice(database + 5).join("/");
  return {
    scope: scope === "private" || scope === "shared" || scope === "public" ? scope : "",
    operation: operation2
  };
}
function zoneName(body) {
  const name = body?.zoneID?.zoneName || body?.zones?.[0]?.zoneID?.zoneName || body?.operations?.[0]?.record?.zoneID?.zoneName || body?.operations?.[0]?.zone?.zoneID?.zoneName || "";
  return knownZones.has(name) ? name : "";
}
function storageScan(body) {
  const keys = Array.isArray(body?.desiredKeys) ? body.desiredKeys : [];
  return Array.isArray(body?.desiredRecordTypes) && keys.some((key2) => key2 === "asset" || key2 === "body" || key2 === "bodyAsset");
}
function lookupCount(body) {
  if (Array.isArray(body?.records)) return body.records.length;
  if (Array.isArray(body?.names)) return body.names.length;
  return 0;
}
function classifyCloudKitRequest({ pathname = "", body = null } = {}) {
  const { scope, operation: operation2 } = operationOf(pathname);
  const zone2 = zoneName(body);
  const storage = storageScan(body);
  let family = "other";
  if (operation2 === "changes/zone" && storage) family = scope === "shared" ? "storage-shared" : "storage-private";
  else if (operation2 === "zones/list") family = scope === "shared" ? "storage-shared" : "storage-private";
  else if (operation2 === "changes/zone" && (zone2 === "ArborNotes" || zone2 === "com.apple.coredata.cloudkit.zone")) family = "legacy-delta";
  else if (operation2 === "changes/zone" && zone2 === "ArborRichDocuments-v1") family = "rich-delta";
  else if (operation2 === "changes/zone" && zone2 === "ArborCollaborativeNotes-v1" && !storage) family = "attachments";
  else if (operation2 === "changes/zone" && attachmentZones.has(zone2)) family = "attachments";
  else if (operation2 === "records/lookup" && zone2 === "ArborNoteVersionsV1") family = "history-repair";
  else if (operation2 === "records/lookup" && (settingsZones.has(zone2) || zone2 === "ArborFilingProvenanceV1")) family = "settings-identity";
  else if (operation2 === "records/lookup" && attachmentZones.has(zone2)) family = "attachments";
  else if (operation2 === "records/lookup" && (zone2 === "ArborNotes" || zone2 === "ArborRichDocuments-v1" || zone2 === "com.apple.coredata.cloudkit.zone") && lookupCount(body) <= 1) family = "open-note";
  else if (operation2 === "records/lookup") family = "settings-identity";
  else if ((operation2 === "records/modify" || operation2 === "records/save") && zone2 === "ArborNoteVersionsV1") family = "history-repair";
  else if ((operation2 === "records/modify" || operation2 === "records/save") && attachmentZones.has(zone2)) family = "attachments";
  else if (operation2 === "records/modify" || operation2 === "records/save" || operation2 === "assets/upload") {
    family = attachmentZones.has(zone2) || operation2 === "assets/upload" ? "attachments" : "save-filing";
  } else if (operation2.startsWith("users/") || operation2 === "zones/modify") family = "settings-identity";
  return {
    family: familyName(family),
    scope: scope === "shared" ? "shared" : scope === "private" ? "private" : "other",
    operation: operation2 || "unknown"
  };
}
function httpCategory(status) {
  if (!Number.isInteger(status)) return "network";
  if (status === 429) return "429";
  if (status === 503) return "503";
  if (status >= 200 && status < 300) return "2xx";
  if (status >= 500) return "5xx";
  if (status >= 400) return "4xx";
  return "other";
}
function traceNetwork(event, target = globalThis) {
  target.__arborRequestTrace?.record?.(event);
}

// ../../website/app/cloudkit-encrypted-web-services.mjs
var CLOUDKIT_WEB_SERVICES = "https://api.apple-cloudkit.com/database/1";
var CLOUDKIT_API_HOST = "api.apple-cloudkit.com";
var CLOUDKIT_ASSET_UPLOAD_RELAY_URL = "https://arbor-icloud-asset-relay.noahveenstra.workers.dev/upload";
var ARBOR_NOTES_ORIGIN = "https://notes.usearbor.app";
var ASSET_GRANT_LIFETIME = 12e4;
var CLOUDKIT_SESSION_MAX_AGE_SECONDS = 14 * 24 * 60 * 60;
var CLOUDKIT_SESSION_STORAGE_PREFIX = "arbor.cloudkit.session.v1.";
function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function cloudKitURL(input) {
  try {
    if (typeof Request !== "undefined" && input instanceof Request) return new URL(input.url);
    return new URL(String(input), globalThis.location && globalThis.location.href || "https://arbor.invalid/");
  } catch {
    return null;
  }
}
function rotatedWebAuthToken(response) {
  const headers = response && response.headers;
  if (!headers || typeof headers.get !== "function") return null;
  return headers.get("x-apple-cloudkit-web-auth-token") || headers.get("x-apple-cloudkit-session") || null;
}
var rateLimitCodes = /* @__PURE__ */ new Set(["THROTTLED", "REQUEST_RATE_LIMITED", "TRY_AGAIN_LATER", "ZONE_BUSY"]);
function cloudKitRetryDelay(error, fallback = 2e3) {
  const statuses = [error?.httpStatus, error?.status, error?.statusCode];
  if (!statuses.includes(429) && !(statuses.includes(503) && Number.isFinite(error?.retryAfter)) && ![error?.code, error?.serverErrorCode, error?.errorCode].some((code2) => rateLimitCodes.has(code2))) return null;
  return Number.isFinite(error.retryAfter) && error.retryAfter >= 0 ? Math.max(250, error.retryAfter * 1e3) : fallback;
}
function retryAfterHeader(response) {
  const value = response?.headers?.get?.("Retry-After");
  if (!value) return void 0;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds;
  const when = Date.parse(value);
  if (Number.isFinite(when)) return Math.max(0, (when - Date.now()) / 1e3);
}
function responseRetryDelay(response, payload, fallback = 2e3) {
  const header = retryAfterHeader(response);
  const delays = [
    cloudKitRetryDelay({
      serverErrorCode: payload?.serverErrorCode,
      httpStatus: response?.status,
      retryAfter: payload?.retryAfter ?? header
    }, fallback),
    ...Array.isArray(payload?.records) ? payload.records.map((record) => cloudKitRetryDelay(record, fallback)) : [],
    ...Array.isArray(payload?.zones) ? payload.zones.map((zone2) => cloudKitRetryDelay(zone2, fallback)) : []
  ].filter((delay) => delay !== null);
  return delays.length ? Math.max(...delays, (header ?? 0) * 1e3) : null;
}
function createCloudKitAuthTransport({
  containerIdentifier: containerIdentifier2,
  fetchImpl = globalThis.fetch,
  tokenStore: suppliedTokenStore,
  documentRef = globalThis.document,
  locationRef = globalThis.location,
  storageRef
} = {}) {
  if (typeof containerIdentifier2 !== "string" || !containerIdentifier2) throw new TypeError("A CloudKit container identifier is required.");
  if (typeof fetchImpl !== "function") throw new TypeError("Fetch is unavailable.");
  const tokenStore = suppliedTokenStore || createCloudKitCookieAuthTokenStore(containerIdentifier2, { documentRef, locationRef, storageRef });
  if (!tokenStore || typeof tokenStore.getToken !== "function" || typeof tokenStore.putToken !== "function") {
    throw new TypeError("A CloudKit auth token store is required.");
  }
  const authTokenStore = Object.freeze({
    getToken(requestedContainer) {
      return requestedContainer === containerIdentifier2 ? tokenStore.getToken(containerIdentifier2) : null;
    },
    putToken(requestedContainer, value) {
      if (requestedContainer === containerIdentifier2) tokenStore.putToken(containerIdentifier2, value);
    }
  });
  let lastConsumedToken = null;
  let queue = Promise.resolve();
  let rateLimitedUntil = 0;
  let sharedRemaining = () => 0;
  let onLimited = () => {
  };
  const setToken = (value) => authTokenStore.putToken(containerIdentifier2, typeof value === "string" && value ? value : null);
  function rememberLimit(delay, hinted) {
    if (!(delay > 0)) return;
    rateLimitedUntil = Math.max(rateLimitedUntil, Date.now() + delay);
    try {
      onLimited({ delay, hinted: Boolean(hinted) });
    } catch {
    }
  }
  function classifyInit(url, init) {
    let body = null;
    if (typeof init?.body === "string") {
      try {
        body = JSON.parse(init.body);
      } catch {
        body = null;
      }
    }
    return classifyCloudKitRequest({ pathname: url?.pathname || "", body });
  }
  function fetchSerialized(input, init, isCurrent) {
    const checkSession = () => {
      if (isCurrent && !isCurrent()) throw new Error("The Apple Account changed during the request.");
    };
    checkSession();
    const originalURL = cloudKitURL(input);
    if (!originalURL || originalURL.hostname !== CLOUDKIT_API_HOST || !originalURL.searchParams.has("ckWebAuthToken")) {
      return fetchImpl(input, init);
    }
    const previous = queue.catch(() => void 0);
    const release = deferred();
    queue = release.promise;
    return previous.then(async () => {
      checkSession();
      const cooldown = Math.max(rateLimitedUntil - Date.now(), sharedRemaining());
      if (cooldown > 0) throw Object.assign(new Error("iCloud is temporarily limiting requests."), {
        code: "THROTTLED",
        httpStatus: 429,
        retryAfter: cooldown / 1e3
      });
      const requestURL = cloudKitURL(input);
      const urlToken = requestURL.searchParams.get("ckWebAuthToken");
      const storedToken = authTokenStore.getToken(containerIdentifier2);
      const currentToken = storedToken || (urlToken !== lastConsumedToken ? urlToken : null);
      if (!currentToken) {
        release.resolve();
        throw new Error("Sign in to CloudKit before running this request.");
      }
      setToken(currentToken);
      lastConsumedToken = currentToken;
      requestURL.searchParams.set("ckWebAuthToken", currentToken);
      const traced = classifyInit(requestURL, init);
      traceNetwork({ kind: "network", family: traced.family, outcome: "start", operation: traced.operation, http: "none", ck: "none" });
      let response;
      try {
        const requestInput = typeof Request !== "undefined" && input instanceof Request ? new Request(requestURL.toString(), input, init) : requestURL.toString();
        if (init?.arborAssetAuthorization && requestURL.pathname.endsWith("/assets/upload")) {
          const relayURL = new URL("/v2/authorize", CLOUDKIT_ASSET_UPLOAD_RELAY_URL);
          const scope = requestURL.pathname.split("/").at(-3);
          response = await fetchImpl(relayURL.href, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: "CloudKit " + currentToken },
            body: JSON.stringify({ ...JSON.parse(init.body), scope }),
            credentials: "omit",
            redirect: "error",
            referrerPolicy: "no-referrer"
          });
        } else {
          response = await fetchImpl(requestInput, init);
        }
      } catch {
        traceNetwork({ kind: "network", family: traced.family, outcome: "error", operation: traced.operation, http: "network", ck: "none" });
        release.resolve();
        throw new Error("CloudKit did not return a usable response.");
      }
      checkSession();
      const headerDelay = responseRetryDelay(response);
      const headerToken = rotatedWebAuthToken(response);
      const hasHeaderToken = typeof headerToken === "string" && Boolean(headerToken);
      if (hasHeaderToken) setToken(headerToken);
      if (!response || !response.body || typeof ReadableStream === "undefined" || typeof Response === "undefined") {
        if (headerDelay !== null) rememberLimit(headerDelay, true);
        traceNetwork({
          kind: "network",
          family: traced.family,
          outcome: response && (response.status === 429 || response.status === 503) ? "throttle" : response && response.ok ? "success" : "error",
          operation: traced.operation,
          http: httpCategory(response?.status),
          ck: headerDelay !== null ? "throttled" : "none"
        });
        release.resolve();
        return response;
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      const tokenPattern = /"ckWebAuthToken"\s*:\s*("(?:\\.|[^"\\])*")/;
      let scanBuffer = "";
      let responseSample = "";
      let foundReplacement = hasHeaderToken;
      let released = false;
      const finish = (clearUnrotatedToken = true, retryDelay = headerDelay, hinted = Number.isFinite(retryAfterHeader(response))) => {
        if (released) return;
        released = true;
        if (retryDelay !== null) rememberLimit(retryDelay, hinted);
        const throttled = retryDelay !== null || response.status === 429 || response.status === 503;
        traceNetwork({
          kind: "network",
          family: traced.family,
          outcome: throttled ? "throttle" : response.ok ? "success" : "error",
          operation: traced.operation,
          http: httpCategory(response.status),
          ck: throttled ? "throttled" : "none"
        });
        if (clearUnrotatedToken && !foundReplacement && retryDelay === null) setToken(null);
        release.resolve();
      };
      const inspect = (chunk, final) => {
        if (responseSample === null && foundReplacement) return;
        const decoded = decoder.decode(chunk || new Uint8Array(), { stream: !final });
        if (responseSample !== null) {
          responseSample = responseSample.length + decoded.length <= 8192 ? responseSample + decoded : null;
        }
        if (foundReplacement) return;
        scanBuffer += decoded;
        const match = tokenPattern.exec(scanBuffer);
        if (match) {
          try {
            const replacement = JSON.parse(match[1]);
            foundReplacement = typeof replacement === "string" && Boolean(replacement);
            setToken(foundReplacement ? replacement : null);
          } catch {
            setToken(null);
          }
        }
        if (!foundReplacement && scanBuffer.length > 1024) scanBuffer = scanBuffer.slice(-1024);
      };
      const rotatedBody = new ReadableStream({
        async pull(controller) {
          try {
            const { value, done } = await reader.read();
            checkSession();
            if (done) {
              inspect(null, true);
              let retryDelay = headerDelay;
              if (responseSample) {
                try {
                  retryDelay = responseRetryDelay(response, JSON.parse(responseSample));
                } catch {
                }
              }
              controller.close();
              let hinted = Number.isFinite(retryAfterHeader(response));
              if (responseSample) {
                try {
                  const parsed = JSON.parse(responseSample);
                  hinted = hinted || [parsed, ...Array.isArray(parsed?.zones) ? parsed.zones : [], ...Array.isArray(parsed?.records) ? parsed.records : []].some((entry) => Number.isFinite(entry?.retryAfter));
                } catch {
                }
              }
              finish(true, retryDelay, hinted);
              return;
            }
            inspect(value, false);
            controller.enqueue(value);
          } catch (error) {
            controller.error(error);
            finish(false);
          }
        },
        cancel(reason) {
          return reader.cancel(reason).finally(function() {
            if (!released) {
              released = true;
              release.resolve();
            }
          });
        }
      });
      return new Response(rotatedBody, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers
      });
    }).catch((error) => {
      release.resolve();
      throw error;
    });
  }
  return Object.freeze({
    authTokenStore,
    retryDelay: () => Math.max(0, rateLimitedUntil - Date.now(), sharedRemaining()),
    holdUntil(until) {
      rateLimitedUntil = Math.max(rateLimitedUntil, Number(until) || 0);
    },
    bindSharedRetry({ remaining, limited } = {}) {
      if (typeof remaining === "function") sharedRemaining = remaining;
      if (typeof limited === "function") onLimited = limited;
    },
    fetch: (input, init) => fetchSerialized(input, init),
    fetchForSession(input, init, isCurrent) {
      if (typeof isCurrent !== "function") throw new TypeError("A current Apple Account session is required.");
      return fetchSerialized(input, init, isCurrent);
    },
    clearToken() {
      rateLimitedUntil = 0;
      setToken(null);
    },
    hasToken() {
      const current = authTokenStore.getToken(containerIdentifier2);
      return typeof current === "string" && current.length > 0;
    }
  });
}
function createCloudKitCookieAuthTokenStore(containerIdentifier2, {
  documentRef = globalThis.document,
  locationRef = globalThis.location,
  storageRef,
  maxAgeSeconds = CLOUDKIT_SESSION_MAX_AGE_SECONDS
} = {}) {
  if (typeof containerIdentifier2 !== "string" || !containerIdentifier2) throw new TypeError("A CloudKit container identifier is required.");
  if (!Number.isInteger(maxAgeSeconds) || maxAgeSeconds < 1) throw new TypeError("A positive CloudKit session lifetime is required.");
  const secure = Boolean(locationRef && locationRef.protocol === "https:");
  const safeContainerSuffix = containerIdentifier2.replace(/[^A-Za-z0-9_.-]/g, "_");
  const cookieName = `${secure ? "__Host-" : ""}arbor-cloudkit-${safeContainerSuffix}`;
  const storageKey = CLOUDKIT_SESSION_STORAGE_PREFIX + encodeURIComponent(containerIdentifier2);
  let sessionStorageRef = storageRef;
  if (sessionStorageRef === void 0) {
    try {
      sessionStorageRef = globalThis.sessionStorage || null;
    } catch (_) {
      sessionStorageRef = null;
    }
  }
  let memoryToken = null;
  let cookiePersistenceFailed = false;
  function readCookie() {
    if (!documentRef) return memoryToken;
    try {
      const prefix = cookieName + "=";
      const entry = String(documentRef.cookie || "").split(";").map((part) => part.trim()).find((part) => part.startsWith(prefix));
      if (!entry) return null;
      const value = entry.slice(prefix.length);
      if (!value) return null;
      try {
        return decodeURIComponent(value);
      } catch (_) {
        return null;
      }
    } catch (_) {
      return null;
    }
  }
  function readSessionToken() {
    if (!sessionStorageRef) return null;
    try {
      const value = sessionStorageRef.getItem(storageKey);
      return typeof value === "string" && value ? value : null;
    } catch (_) {
      return null;
    }
  }
  function writeSessionToken(value) {
    if (!sessionStorageRef) return;
    try {
      if (value) sessionStorageRef.setItem(storageKey, value);
      else sessionStorageRef.removeItem(storageKey);
    } catch (_) {
    }
  }
  function getToken(requestedContainer) {
    if (requestedContainer !== containerIdentifier2) return null;
    const stored = readCookie();
    if (typeof stored === "string" && stored) {
      memoryToken = stored;
      cookiePersistenceFailed = false;
      writeSessionToken(null);
      return memoryToken;
    }
    const sessionToken = readSessionToken();
    if (sessionToken) return memoryToken = sessionToken;
    return cookiePersistenceFailed ? memoryToken : memoryToken = null;
  }
  function putToken(requestedContainer, value) {
    if (requestedContainer !== containerIdentifier2) return;
    memoryToken = typeof value === "string" && value ? value : null;
    if (documentRef) {
      const encoded = memoryToken ? encodeURIComponent(memoryToken) : "";
      const maxAge = memoryToken ? maxAgeSeconds : 0;
      const secureAttribute = secure ? "; Secure" : "";
      try {
        documentRef.cookie = `${cookieName}=${encoded}; Path=/; SameSite=Lax; Max-Age=${maxAge}${secureAttribute}`;
      } catch (_) {
      }
    }
    cookiePersistenceFailed = Boolean(memoryToken && readCookie() !== memoryToken);
    writeSessionToken(cookiePersistenceFailed ? memoryToken : null);
  }
  return Object.freeze({ getToken, putToken });
}
function safeErrorCode(payload) {
  const code2 = String(payload && payload.serverErrorCode || "REQUEST_FAILED");
  return /^[A-Z_]+$/.test(code2) ? code2 : "REQUEST_FAILED";
}
function cloudKitReason(value) {
  if (typeof value !== "string") return "";
  const reason = value.replace(/[\u0000-\u001f\u007f]+/gu, " ").replace(/\s+/gu, " ").trim();
  if (!reason || reason.length > 180 || /ckAPIToken|ckWebAuthToken|https?:\/|Bearer\s/i.test(reason)) return "";
  return reason;
}
function withCloudKitReason(sentence, error) {
  const reason = cloudKitReason(typeof error === "string" ? error : error?.reason);
  if (!reason || sentence.includes(reason)) return sentence;
  const text4 = reason.endsWith(".") ? reason : reason + ".";
  return sentence.endsWith(".") ? sentence.replace(/\.$/u, ": " + text4) : sentence + ": " + text4;
}
function cloudKitFailure(payload) {
  const nested = [].concat(payload?.records || [], payload?.zones || []).find((item) => item && typeof item === "object" && (item.serverErrorCode || item.reason));
  const topCode = safeErrorCode(payload);
  const nestedCode = nested ? safeErrorCode(nested) : "";
  const code2 = topCode === "REQUEST_FAILED" || topCode === "ATOMIC_ERROR" ? nestedCode && nestedCode !== "REQUEST_FAILED" ? nestedCode : topCode : topCode;
  const topReason = cloudKitReason(payload?.reason);
  const nestedReason = cloudKitReason(nested?.reason);
  const reason = !topReason || topReason === "Atomic failure" ? nestedReason || topReason : topReason;
  return { code: code2, reason };
}
function cloudKitError(message, payload, { operation: operation2 = null, httpStatus = null } = {}) {
  const failure = cloudKitFailure(payload);
  const error = new Error(`${message} (${failure.code}).`);
  error.code = failure.code;
  if (failure.reason) error.reason = failure.reason;
  if (Number.isFinite(payload?.retryAfter) && payload.retryAfter >= 0) error.retryAfter = payload.retryAfter;
  if (typeof operation2 === "string" && /^[a-z]+(?:\/[a-z]+)+$/.test(operation2)) error.operation = operation2;
  if (Number.isInteger(httpStatus) && httpStatus >= 0) error.httpStatus = httpStatus;
  return error;
}
var CloudKitEncryptedWebServices = class {
  constructor({
    containerIdentifier: containerIdentifier2,
    environment,
    apiToken,
    authTokenStore,
    databaseScope = "private",
    fetchImpl = globalThis.fetch,
    assetUploadRelayURL = CLOUDKIT_ASSET_UPLOAD_RELAY_URL,
    authorizeAssetRelay = environment === "production" && globalThis.location?.origin === ARBOR_NOTES_ORIGIN
  }) {
    if (!containerIdentifier2 || !environment || !apiToken) throw new TypeError("CloudKit configuration is incomplete.");
    if (!authTokenStore || typeof authTokenStore.getToken !== "function" || typeof authTokenStore.putToken !== "function") {
      throw new TypeError("An authentication token store is required.");
    }
    if (typeof fetchImpl !== "function") throw new TypeError("Fetch is unavailable.");
    if (databaseScope !== "private" && databaseScope !== "shared") throw new TypeError("An authenticated database scope is required.");
    this.databaseScope = databaseScope;
    this.containerIdentifier = containerIdentifier2;
    this.environment = environment;
    this.apiToken = apiToken;
    this.authTokenStore = authTokenStore;
    this.fetchImpl = fetchImpl;
    this.assetUploadRelayURL = assetUploadRelayURL;
    this.authorizeAssetRelay = authorizeAssetRelay;
    this.assetUploadGrants = /* @__PURE__ */ new Map();
    this.pending = Promise.resolve();
  }
  createEncryptedStringRecord(recordType, recordName2, fieldName, value, zoneID) {
    if (![recordType, recordName2, fieldName].every((part) => typeof part === "string" && part.length > 0)) {
      throw new TypeError("Record type, name, and field name are required.");
    }
    if (typeof value !== "string") throw new TypeError("Encrypted string values must be strings.");
    return this.#request("records/modify", {
      operations: [{
        operationType: "create",
        record: {
          recordType,
          recordName: recordName2,
          fields: { [fieldName]: { value, type: "STRING", isEncrypted: true } }
        }
      }],
      ...zoneID ? { zoneID } : {}
    }).then((payload) => {
      const result = payload.records && payload.records[0];
      if (!result || result.serverErrorCode) throw cloudKitError("CloudKit record creation failed", result || payload);
      return result;
    });
  }
  updateEncryptedStringRecord(recordType, recordName2, fieldName, value, recordChangeTag, zoneID) {
    if (![recordType, recordName2, fieldName, recordChangeTag].every((part) => typeof part === "string" && part.length > 0)) {
      throw new TypeError("Record type, name, field, and change tag are required.");
    }
    if (typeof value !== "string") throw new TypeError("Encrypted string values must be strings.");
    return this.#request("records/modify", {
      operations: [{
        operationType: "update",
        record: {
          recordType,
          recordName: recordName2,
          recordChangeTag,
          fields: { [fieldName]: { value, type: "STRING", isEncrypted: true } }
        }
      }],
      ...zoneID ? { zoneID } : {}
    }).then((payload) => {
      const result = payload.records && payload.records[0];
      if (!result || result.serverErrorCode) throw cloudKitError("CloudKit record update failed", result || payload);
      return result;
    });
  }
  ensureRecordZone(zoneNameOrID) {
    const zoneID = typeof zoneNameOrID === "string" ? { zoneName: zoneNameOrID } : zoneNameOrID;
    if (!zoneID || typeof zoneID.zoneName !== "string" || !zoneID.zoneName) throw new TypeError("A record zone is required.");
    return this.#request("zones/modify", {
      operations: [{ operationType: "create", zone: { zoneID } }]
    }).then((payload) => {
      const result = payload.zones && payload.zones[0];
      const error = result && result.serverErrorCode ? result : payload.serverErrorCode ? payload : null;
      if (error && !["ZONE_ALREADY_EXISTS", "ALREADY_EXISTS", "EXISTS"].includes(safeErrorCode(error))) {
        throw cloudKitError("CloudKit zone creation failed", error, { operation: "zones/modify" });
      }
      if (!error && (!result || !result.zoneID || result.zoneID.zoneName !== zoneID.zoneName)) throw new TypeError("CloudKit did not confirm creation of the Arbor sync zone.");
      return { zoneID, alreadyExists: Boolean(error || result && result.serverErrorCode), record: result || null };
    });
  }
  listRecordZones() {
    return this.#request("zones/list", void 0, "GET");
  }
  fetchRecordZoneChanges(zoneID, syncToken, resultsLimit = 200) {
    if (!zoneID || typeof zoneID.zoneName !== "string" || !zoneID.zoneName || zoneID.zoneName === "_defaultZone") {
      throw new TypeError("A custom record zone is required.");
    }
    const zone2 = { zoneID };
    if (syncToken) zone2.syncToken = syncToken;
    return this.#request("changes/zone", { zones: [zone2], resultsLimit });
  }
  lookupRecords(recordNames, zoneID, desiredKeys) {
    if (!Array.isArray(recordNames) || recordNames.some((name) => typeof name !== "string" || !name)) {
      throw new TypeError("Record names are required.");
    }
    if (recordNames.length > 200) throw new RangeError("CloudKit accepts at most 200 record lookups per request.");
    const body = { records: recordNames.map((recordName2) => ({ recordName: recordName2 })) };
    if (zoneID) body.zoneID = zoneID;
    if (Array.isArray(desiredKeys)) body.desiredKeys = desiredKeys;
    return this.#request("records/lookup", body);
  }
  modifyRecords(operations, zoneID, atomic = true) {
    if (!Array.isArray(operations) || !operations.length) throw new TypeError("Record operations are required.");
    if (operations.length > 200) throw new RangeError("CloudKit accepts at most 200 record operations per request.");
    return this.#request("records/modify", {
      operations,
      atomic,
      ...zoneID ? { zoneID } : {}
    });
  }
  updateMetadataRecord(operation2, zoneID) {
    if (!operation2 || operation2.operationType !== "update" || !operation2.record || typeof operation2.record.recordType !== "string" || typeof operation2.record.recordName !== "string" || typeof operation2.record.recordChangeTag !== "string" || !operation2.record.recordChangeTag || !operation2.record.fields || typeof operation2.record.fields !== "object" || !Object.keys(operation2.record.fields).length) {
      throw new TypeError("A revision-checked metadata update is required.");
    }
    return this.modifyRecords([operation2], zoneID, true).then((payload) => {
      const result = payload.records && payload.records[0];
      if (!result || result.serverErrorCode) {
        throw cloudKitError("CloudKit note metadata update failed", result || payload, { operation: "records/modify" });
      }
      return result;
    });
  }
  requestAssetUploads(tokens, zoneID) {
    if (!Array.isArray(tokens) || !tokens.length) throw new TypeError("Asset upload fields are required.");
    if (tokens.length > 200) throw new RangeError("CloudKit accepts at most 200 asset upload fields per request.");
    return this.#request("assets/upload", { tokens, ...zoneID ? { zoneID } : {} }).then((result) => {
      if (this.authorizeAssetRelay) {
        const now = Date.now();
        for (const [url, grant] of this.assetUploadGrants) {
          if (grant.expires <= now) this.assetUploadGrants.delete(url);
        }
        for (const row of result.tokens || []) {
          if (typeof row?.arborUploadGrant !== "string") continue;
          this.assetUploadGrants.set(cloudKitAssetURL(row.url).href, { value: row.arborUploadGrant, expires: now + ASSET_GRANT_LIFETIME });
        }
      }
      return result;
    });
  }
  async uploadAssetData(uploadURL, data) {
    if (typeof uploadURL !== "string" || !uploadURL || !(data instanceof Blob || data instanceof ArrayBuffer || ArrayBuffer.isView(data))) {
      throw new TypeError("An asset upload URL and file data are required.");
    }
    const appleUploadURL = cloudKitAssetURL(uploadURL);
    const bytes = data instanceof Blob ? data.slice() : data;
    const uploadHost = appleUploadURL.hostname;
    const relayURL = new URL(this.assetUploadRelayURL);
    let targetHeader = { "X-Arbor-Upload-URL": appleUploadURL.href };
    if (this.authorizeAssetRelay) {
      if (relayURL.origin !== new URL(CLOUDKIT_ASSET_UPLOAD_RELAY_URL).origin) throw new TypeError("Unexpected asset relay origin.");
      const grant = this.assetUploadGrants.get(appleUploadURL.href);
      this.assetUploadGrants.delete(appleUploadURL.href);
      if (!grant || grant.expires <= Date.now()) throw cloudKitError("The upload authorization expired", {
        serverErrorCode: "TRY_AGAIN_LATER"
      }, { operation: "assets/transfer" });
      relayURL.pathname = "/v2/upload";
      targetHeader = { "X-Arbor-Upload-Grant": grant.value };
    }
    if (relayURL.protocol !== "https:") throw new TypeError("The CloudKit asset upload relay must use HTTPS.");
    const request = {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        ...targetHeader
      },
      body: bytes,
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer"
    };
    let response;
    try {
      response = await this.fetchImpl(relayURL.href, request);
    } catch (error) {
      console.warn("CloudKit asset relay failed before receiving a response.", {
        assetHost: uploadHost,
        relayHost: relayURL.hostname,
        errorName: typeof error?.name === "string" ? error.name : "Error"
      });
      throw cloudKitError("Couldn\u2019t upload the sharing snapshot to iCloud.", { serverErrorCode: "NETWORK_ERROR" }, { operation: "assets/transfer" });
    }
    let payload;
    try {
      payload = await response.json();
    } catch {
      const rejected = !response.ok;
      throw cloudKitError(
        rejected ? "iCloud rejected the asset upload with an unreadable response." : "iCloud returned an unreadable upload response.",
        { serverErrorCode: rejected ? "ASSET_UPLOAD_REJECTED" : "INVALID_RESPONSE" },
        { operation: "assets/transfer", httpStatus: response.status }
      );
    }
    if (!response.ok || !payload || payload.serverErrorCode) throw cloudKitError("CloudKit asset upload failed", payload || {}, { operation: "assets/transfer", httpStatus: response.status });
    const asset = payload.singleFile || payload;
    if (!asset || typeof asset !== "object" || typeof asset.fileChecksum !== "string" || !asset.fileChecksum) {
      throw new Error("CloudKit asset upload did not confirm the file.");
    }
    return asset;
  }
  lookupRecord(recordName2, desiredKeys, zoneID) {
    if (typeof recordName2 !== "string" || !recordName2) throw new TypeError("Record name is required.");
    const payload = { records: [{ recordName: recordName2 }] };
    if (Array.isArray(desiredKeys)) payload.desiredKeys = desiredKeys;
    if (zoneID) payload.zoneID = zoneID;
    return this.#request("records/lookup", payload).then((response) => {
      const result = response.records && response.records[0];
      if (!result || result.serverErrorCode) throw cloudKitError("CloudKit record lookup failed", result || response);
      return result;
    });
  }
  deleteRecord(recordName2, zoneID) {
    if (typeof recordName2 !== "string" || !recordName2) throw new TypeError("Record name is required.");
    const gone = /* @__PURE__ */ new Set(["NOT_FOUND", "RECORD_NOT_FOUND", "UNKNOWN_ITEM"]);
    const stale = /* @__PURE__ */ new Set(["SERVER_RECORD_CHANGED", "CONFLICT", "RECORD_CHANGED"]);
    const remove = (recordChangeTag) => this.#request("records/modify", {
      operations: [{ operationType: recordChangeTag ? "delete" : "forceDelete", record: {
        recordName: recordName2,
        ...recordChangeTag ? { recordChangeTag } : {}
      } }],
      ...zoneID ? { zoneID } : {}
    }).then((payload) => {
      const result = payload.records && payload.records[0];
      if (result?.serverErrorCode && gone.has(result.serverErrorCode)) return { recordName: recordName2, deleted: true };
      if (!result || result.serverErrorCode) throw cloudKitError("CloudKit record cleanup failed", result || payload);
      return result;
    });
    const current = () => this.lookupRecord(recordName2, void 0, zoneID).then((record) => typeof record.recordChangeTag === "string" ? record.recordChangeTag : "");
    const once = () => current().then(remove);
    return once().catch((error) => {
      if (gone.has(error?.code)) return { recordName: recordName2, deleted: true };
      if (!stale.has(error?.code)) throw error;
      return once();
    });
  }
  request(operation2, body, method = "POST") {
    if (typeof operation2 !== "string" || !/^[a-z]+(?:\/[a-z]+)+$/.test(operation2)) throw new TypeError("A valid CloudKit operation is required.");
    if (method !== "GET" && method !== "POST") throw new TypeError("A valid CloudKit method is required.");
    return this.#request(operation2, body, method);
  }
  #request(operation2, body, method = "POST") {
    const request = () => this.#send(operation2, body, method);
    const result = this.pending.then(request, request);
    this.pending = result.catch(() => void 0);
    return result;
  }
  async #send(operation2, body, method = "POST") {
    const token = this.authTokenStore.getToken(this.containerIdentifier);
    if (typeof token !== "string" || !token) throw new Error("Sign in to CloudKit before running this request.");
    const url = new URL(`${CLOUDKIT_WEB_SERVICES}/${encodeURIComponent(this.containerIdentifier)}/${encodeURIComponent(this.environment)}/${this.databaseScope}/${operation2}`);
    url.searchParams.set("ckAPIToken", this.apiToken);
    url.searchParams.set("ckWebAuthToken", token);
    let response;
    try {
      response = await this.fetchImpl(url.toString(), method === "GET" ? { method: "GET" } : {
        method: "POST",
        headers: { "Content-Type": "text/plain; charset=UTF-8" },
        body: JSON.stringify(body),
        ...this.authorizeAssetRelay && operation2 === "assets/upload" ? { arborAssetAuthorization: true } : {}
      });
    } catch (error) {
      if (cloudKitRetryDelay(error) !== null) throw error;
      throw cloudKitError("CloudKit Web Services did not return a usable response", { serverErrorCode: "NETWORK_ERROR" }, { operation: operation2 });
    }
    let payload;
    try {
      payload = await response.json();
    } catch {
      if (response?.status === 429) throw cloudKitError(
        "iCloud is temporarily limiting requests.",
        { serverErrorCode: "THROTTLED", retryAfter: retryAfterHeader(response) },
        { operation: operation2, httpStatus: 429 }
      );
      throw cloudKitError("CloudKit Web Services returned an unreadable response", { serverErrorCode: "INVALID_RESPONSE" }, {
        operation: operation2,
        httpStatus: response && response.status
      });
    }
    const headerToken = rotatedWebAuthToken(response);
    const replacement = typeof headerToken === "string" && headerToken || payload && payload.ckWebAuthToken;
    const retryDelay = responseRetryDelay(response, payload, 0);
    if (replacement || retryDelay === null) this.authTokenStore.putToken(this.containerIdentifier, replacement || null);
    const zoneAlreadyExists = operation2 === "zones/modify" && ["ZONE_ALREADY_EXISTS", "ALREADY_EXISTS", "EXISTS"].includes(safeErrorCode(payload));
    if (!response.ok && !zoneAlreadyExists || payload.serverErrorCode && !zoneAlreadyExists) {
      throw cloudKitError("CloudKit Web Services request failed", {
        ...payload,
        serverErrorCode: payload?.serverErrorCode ?? (response.status === 429 ? "THROTTLED" : void 0),
        retryAfter: retryDelay > 0 ? retryDelay / 1e3 : payload?.retryAfter
      }, { operation: operation2, httpStatus: response.status });
    }
    if (retryDelay !== null && !replacement) return payload;
    if (typeof replacement !== "string" || !replacement) {
      throw cloudKitError("CloudKit did not return a replacement authentication token", { serverErrorCode: "MISSING_AUTH_TOKEN" }, {
        operation: operation2,
        httpStatus: response.status
      });
    }
    return payload;
  }
};

// ../../website/app/attachments/cloud.mjs
var maxSharedAttachmentBytes = 300 * 1024 * 1024;
var attachmentZone = Object.freeze({ zoneName: "ArborAttachmentOriginals-v1" });
function attachmentAssetField(value) {
  return { type: "ASSETID", value };
}
var writableAssetKeys = ["wrappingKey", "fileChecksum", "receipt", "referenceChecksum"];
function attachmentAssetValue(upload, byteCount) {
  if (!upload || typeof upload !== "object" || Array.isArray(upload) || !Number.isSafeInteger(byteCount) || byteCount < 0 || upload.size !== byteCount) {
    throw new Error("The attachment upload is incomplete.");
  }
  const value = {};
  for (const key2 of writableAssetKeys) {
    const part = upload[key2];
    if (typeof part !== "string" || !part) throw new Error("The attachment upload is incomplete.");
    value[key2] = part;
  }
  value.size = byteCount;
  return value;
}

// codec.mjs
var import_validate_document = __toESM(require_validate_document(), 1);
var utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
var encoder = new TextEncoder();
function ordered(value, depth = 0) {
  if (depth > 96) throw new RangeError("Document nesting exceeds the reader limit");
  if (Array.isArray(value)) return value.map((item) => ordered(item, depth + 1));
  if (value && typeof value === "object") {
    if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) {
      throw new TypeError("Expected a JSON object");
    }
    return Object.fromEntries(Object.keys(value).sort().map((key2) => [key2, ordered(value[key2], depth + 1)]));
  }
  if (typeof value === "string" && value.isWellFormed()) return value;
  if (typeof value === "boolean" || Number.isSafeInteger(value)) return value;
  throw new TypeError("Unsupported JSON value or invalid Unicode");
}
function encodeDocument(doc) {
  const canonical = ordered(doc);
  if (!(0, import_validate_document.default)(canonical)) throw new TypeError("Unsupported Arbor rich-text document");
  return encoder.encode(JSON.stringify(canonical));
}
function decodeDocument(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError("Expected UTF-8 document bytes");
  const source = utf8.decode(bytes);
  const doc = JSON.parse(source);
  const encoded = encodeDocument(doc);
  if (encoded.length !== bytes.length || !encoded.every((byte, i) => byte === bytes[i])) {
    throw new TypeError("Unsupported document encoding");
  }
  return doc;
}

// generated-title.mjs
var generatedTitlePrefix = "generated-title-";
var uuid2 = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u;
var fingerprintPattern = /^[0-9a-f]{64}$/u;
var encoder2 = new TextEncoder();
var placeholders = /* @__PURE__ */ new Set(["untitled", "new note", "voice note"]);
var graphemes = new Intl.Segmenter(void 0, { granularity: "grapheme" });
function generatedTitleNoteID(recordName2) {
  if (typeof recordName2 !== "string" || !recordName2.startsWith(generatedTitlePrefix)) return null;
  const id = recordName2.slice(generatedTitlePrefix.length);
  return uuid2.test(id) ? id : null;
}
function readGeneratedTitlePayload(value, noteID) {
  if (typeof value !== "string" || encoder2.encode(value).length > 8192) return null;
  let payload;
  try {
    payload = JSON.parse(value);
  } catch {
    return null;
  }
  if (!payload || Object.keys(payload).sort().join(",") !== "bodyFingerprint,noteID,title,version" || payload.version !== 1 || payload.noteID !== noteID || !uuid2.test(noteID) || typeof payload.bodyFingerprint !== "string" || !fingerprintPattern.test(payload.bodyFingerprint) || typeof payload.title !== "string" || !payload.title || payload.title !== payload.title.trim() || encoder2.encode(payload.title).length > 2048 || placeholders.has(payload.title.toLowerCase()) || /[\r\n\u0085\u2028\u2029]/u.test(payload.title) || [...graphemes.segment(payload.title)].length > 100) return null;
  return payload;
}
function matchingGeneratedTitle(note, metadata) {
  if (note?.shared !== false || note.title !== "Untitled" || note.hasAuthoredTitle || !metadata || note.bodyFingerprint !== metadata.bodyFingerprint || note.recordName !== "rich-note-" + metadata.noteID) return "";
  return metadata.title;
}

// cloudkit-document.mjs
var richDocumentZone = Object.freeze({ zoneName: "ArborRichDocuments-v1" });
var type2 = "ArborNote";
var inlineLimit = 256 * 1024;
var uuid3 = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u;
var text = new TextDecoder("utf-8", { fatal: true });
var utf82 = new TextEncoder();
var field = (type3, value) => ({ type: type3, value });
var InvalidRichRecord = class extends Error {
};
function changedError(current, writeRejected = false) {
  return Object.assign(
    new Error("The rich note changed. Keep the local draft and reopen its current revision."),
    { code: "SERVER_RECORD_CHANGED", current, writeRejected }
  );
}
var missing = /* @__PURE__ */ new Set(["UNKNOWN_ITEM", "RECORD_NOT_FOUND", "NOT_FOUND", "ZONE_NOT_FOUND"]);
async function digest2(bytes) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
function sameBytes(left, right) {
  return left.length === right.length && left.every((byte, index) => byte === right[index]);
}
function recordName(id) {
  if (!uuid3.test(id)) throw new TypeError("Expected a lowercase note UUID.");
  return "rich-note-" + id;
}
function cloudKitDocuments({ config, transport, isCurrent, accountID, fetchAsset = fetch }) {
  if (config?.environment !== "production" || config.containerIdentifier !== containerIdentifier || typeof isCurrent !== "function" || !transport?.authTokenStore || typeof transport.fetchForSession !== "function") {
    throw new TypeError("A private Arbor production session is required.");
  }
  function checkSession() {
    if (!isCurrent()) throw new Error("The Apple Account changed during the note operation.");
  }
  const replica = transport.replicaDatabase;
  if ("replicaDatabase" in transport && (replica?.databaseScope !== "private" || typeof replica.readAsset !== "function")) {
    throw new TypeError("An unlocked private replica is required.");
  }
  const client = replica ?? new CloudKitEncryptedWebServices({
    containerIdentifier,
    environment: "production",
    apiToken: config.apiToken,
    databaseScope: "private",
    authTokenStore: {
      getToken(container) {
        checkSession();
        return transport.authTokenStore.getToken(container);
      },
      putToken(...args) {
        if (isCurrent()) transport.authTokenStore.putToken(...args);
      }
    },
    fetchImpl: (input, init) => transport.fetchForSession(input, init, isCurrent)
  });
  async function lookup(id) {
    checkSession();
    try {
      const record = await client.lookupRecord(recordName(id), void 0, richDocumentZone);
      checkSession();
      return record;
    } catch (error) {
      checkSession();
      if (missing.has(error.code)) return null;
      throw error;
    }
  }
  function ownZone(zone2) {
    if (!zone2 || zone2.zoneName !== richDocumentZone.zoneName) return false;
    const owner = zone2.ownerRecordName || zone2.ownerName;
    return !owner || !accountID || owner === accountID || owner === "_defaultOwner";
  }
  async function readRecord(id, record) {
    const fields = record.fields;
    if (record.zoneID && !ownZone(record.zoneID) || record.recordName !== recordName(id) || record.recordType !== type2 || !record.recordChangeTag || fields?.noteUUID?.value !== id || fields.schemaEpoch?.value !== 2) {
      throw new InvalidRichRecord("iCloud returned an incompatible note identity or format.");
    }
    let body;
    if (fields.bodyStorageRaw?.value === "rich-v1-inline" && typeof fields.body?.value === "string") {
      body = utf82.encode(fields.body.value);
    } else if (fields.bodyStorageRaw?.value === "rich-v1-asset") {
      checkSession();
      if (replica) {
        body = await replica.readAsset(fields.bodyAsset?.value);
      } else {
        const url = cloudKitAssetURL(fields.bodyAsset?.value?.downloadURL);
        const response = await fetchAsset(url, { cache: "no-store", credentials: "omit", redirect: "error" });
        if (!response.ok) throw new Error("The rich note asset could not be read.");
        body = new Uint8Array(await response.arrayBuffer());
      }
      if (body.length !== fields.bodyAsset.value.size) throw new Error("The rich note asset is incomplete.");
    } else {
      throw new InvalidRichRecord("iCloud returned an unsupported rich note encoding.");
    }
    if (await digest2(body) !== fields.contentFingerprint?.value) throw new InvalidRichRecord("The rich note checksum did not match.");
    try {
      decodeDocument(body);
    } catch (error) {
      throw new InvalidRichRecord(error.message, { cause: error });
    }
    checkSession();
    const path = fields.relativePath?.value;
    if (path != null && typeof path !== "string") throw new InvalidRichRecord("Invalid rich-note location.");
    return {
      id,
      path,
      folder: (path || "").split("/").slice(0, -1).join("/"),
      archived: fields.archivedAt?.value != null || /^Archive\//iu.test(path || ""),
      archivedAt: fields.archivedAt?.value ?? null,
      starred: Number(fields.isStarred?.value || 0) !== 0,
      shared: Boolean(record.share || record.parent || record.shareInfo),
      revision: record.recordChangeTag,
      format: "arbor.rich-text",
      body,
      bodyFingerprint: fields.contentFingerprint.value,
      created: fields.createdAt?.value ?? record.created?.timestamp,
      authoredAt: fields.modifiedAt?.value ?? null,
      modified: fields.modifiedAt?.value ?? record.modified?.timestamp
    };
  }
  async function read(id) {
    const record = await lookup(id);
    return record ? readRecord(id, record) : null;
  }
  async function readProposalBatch(ids, active) {
    checkSession();
    if (!active() || !ids.length) return /* @__PURE__ */ new Map();
    const names = new Set(ids.map(recordName));
    const result = await client.lookupRecords([...names], richDocumentZone);
    const records = /* @__PURE__ */ new Map();
    for (const record of result.records || []) {
      const name = record.recordName;
      if (names.has(name)) records.set(name, records.has(name) ? null : record);
    }
    const readable = /* @__PURE__ */ new Map();
    for (const id of ids) {
      checkSession();
      if (!active()) break;
      const record = records.get(recordName(id));
      if (cloudKitRetryDelay(record) !== null) throw record;
      if (!record || record.deleted || record.serverErrorCode || record.share || record.parent || record.shareInfo || record.fields?.archivedAt?.value != null) continue;
      try {
        readable.set(id, await readRecord(id, record));
      } catch (error) {
        checkSession();
        if (cloudKitRetryDelay(error) !== null) throw error;
      }
    }
    return readable;
  }
  async function changes(cursor, { filingIds, includeUnfiled = false, proposalMetadata = false } = {}) {
    checkSession();
    let page;
    try {
      const result = proposalMetadata ? await client.request("changes/zone", {
        zones: [{ zoneID: richDocumentZone, ...cursor ? { syncToken: cursor } : {} }],
        resultsLimit: 200,
        desiredKeys: ["noteUUID", "schemaEpoch", "relativePath", "archivedAt", "modifiedAt"]
      }) : await client.fetchRecordZoneChanges(richDocumentZone, cursor, 50);
      checkSession();
      if (filingIds && (result.zones?.length !== 1 || result.zones[0].moreComing != null && typeof result.zones[0].moreComing !== "boolean")) throw new Error("Incomplete private rich-note zone.");
      page = result.zones?.find((zone2) => ownZone(zone2.zoneID));
      if (!page) throw new Error("iCloud returned a different rich-note zone.");
      if (page.serverErrorCode) throw Object.assign(new Error("The rich-note list could not be refreshed."), { code: page.serverErrorCode });
    } catch (error) {
      checkSession();
      if (error.code === "ZONE_NOT_FOUND") return { missing: true, entries: [] };
      throw error;
    }
    if (!Array.isArray(page.records) || !page.syncToken && (page.moreComing || page.records.length) || page.syncToken != null && typeof page.syncToken !== "string") {
      throw new Error("iCloud returned an incomplete rich-note change page.");
    }
    const entries = [];
    const generatedTitles = [], filingRequests = [];
    if (proposalMetadata && page.deletedRecords != null && !Array.isArray(page.deletedRecords)) {
      throw new Error("iCloud returned incomplete rich-note deletions.");
    }
    const records = proposalMetadata ? [...page.records, ...(page.deletedRecords || []).map((record) => ({ ...record, deleted: true }))] : page.records;
    for (const record of records) {
      const name = record.recordName;
      if (!filingIds && name?.startsWith("filing-v1-")) {
        let job;
        try {
          job = readRequest(record, accountID);
        } catch {
          job = null;
        }
        filingRequests.push({ id: name.slice(10), job });
        continue;
      }
      const generatedTitleID = !filingIds && generatedTitleNoteID(name);
      if (generatedTitleID) {
        if (record.zoneID && !ownZone(record.zoneID)) continue;
        const valid = !record.deleted && !record.serverErrorCode && record.recordType === "ArborMetadataState" && record.recordChangeTag && !record.share && !record.parent && !record.shareInfo;
        generatedTitles.push({ id: generatedTitleID, value: valid ? readGeneratedTitlePayload(record.fields?.payloadJSON?.value, generatedTitleID) : null });
        continue;
      }
      if (typeof name !== "string" || !name.startsWith("rich-note-")) continue;
      const id = name.slice("rich-note-".length);
      if (!uuid3.test(id)) {
        if (filingIds) throw new Error("Invalid rich-note identity.");
        continue;
      }
      if (record.zoneID && !ownZone(record.zoneID)) throw new Error("iCloud returned a different rich-note zone.");
      if (record.serverErrorCode) throw new Error("iCloud returned an incomplete rich-note change.");
      if (proposalMetadata && !record.deleted) {
        const fields2 = record.fields;
        const path2 = fields2?.relativePath?.value;
        if (record.recordType !== type2 || fields2?.schemaEpoch?.value !== 2 || fields2?.noteUUID?.value !== id || !record.recordChangeTag || path2 != null && typeof path2 !== "string") {
          entries.push({ id, omitted: true });
          continue;
        }
        const unavailable = Boolean(record.share || record.parent || record.shareInfo || fields2.archivedAt?.value != null || /^Archive\//iu.test(path2 || ""));
        entries.push({
          id,
          revision: record.recordChangeTag,
          omitted: unavailable,
          folder: (path2 || "").split("/").slice(0, -1).join("/"),
          modified: fields2.modifiedAt?.value ?? record.modified?.timestamp
        });
        continue;
      }
      if (record.deleted || record.recordType !== type2 || record.fields?.schemaEpoch?.value !== 2) {
        if (filingIds && !record.deleted) throw new Error("Unknown rich-note format.");
        entries.push({ id, removed: true });
        continue;
      }
      if (filingIds) {
        const path2 = record.fields.relativePath?.value;
        if (path2 != null && typeof path2 !== "string") throw new Error("Unknown rich-note location.");
        if (record.share || record.parent || record.shareInfo || record.fields.archivedAt?.value != null || /^Archive\//iu.test(path2 || "") || !includeUnfiled && !filingIds.has(name) && !path2?.includes("/")) {
          entries.push({ id, omitted: true });
          continue;
        }
      }
      let checked;
      try {
        checked = await readRecord(id, record);
      } catch (error) {
        checkSession();
        if (filingIds || !(error instanceof InvalidRichRecord)) throw error;
        entries.push({ id, removed: true });
        continue;
      }
      const fields = record.fields;
      const path = fields.relativePath?.value || "";
      entries.push({
        id,
        body: checked.body,
        bodyFingerprint: checked.bodyFingerprint,
        revision: checked.revision,
        folder: path.slice(0, Math.max(0, path.lastIndexOf("/"))),
        hasLocation: fields.relativePath?.value != null,
        archived: checked.archived,
        archivedAt: checked.archivedAt,
        shared: checked.shared,
        created: checked.created,
        modified: checked.modified
      });
    }
    checkSession();
    return { entries, generatedTitles, filingRequests, cursor: page.syncToken || cursor, more: !!page.moreComing };
  }
  async function outstanding(current, fingerprint, options) {
    if (!current || current.shared || current.archived || current.path != null) return null;
    let row;
    try {
      row = await client.lookupRecord("filing-v1-" + current.id, ["payloadJSON"], richDocumentZone);
    } catch (error) {
      if (missing.has(error.code)) return null;
      throw error;
    }
    checkSession();
    return revisedRequest(row, accountID, current, fingerprint, options);
  }
  async function moveFolder(id, revision, fromFolder, toFolder, canWrite, validate2 = async () => true, lease) {
    const name = recordName(id);
    const current = await read(id);
    const validPath = (path2) => typeof path2 === "string" && (!path2 || path2.split("/").every((part) => part && part !== "." && part !== ".."));
    if (!revision || current?.revision !== revision || current.archived || current.shared || current.folder !== fromFolder || !validPath(toFolder) || fromFolder === toFolder || !canWrite()) throw changedError(current);
    if (!await validate2() || !canWrite()) throw changedError(current);
    const filename = current.path?.split("/").pop() || name;
    const path = toFolder ? toFolder + "/" + filename : filename;
    checkSession();
    const operations = [{ operationType: "update", record: {
      recordName: name,
      recordType: type2,
      recordChangeTag: revision,
      fields: { relativePath: field("STRING", path) }
    } }];
    if (lease) {
      const terminal2 = lease.placement();
      if (!terminal2 || terminal2.record.recordName !== "filing-v1-" + id || lease.revision !== revision) throw changedError();
      operations.push(terminal2);
    } else if (!fromFolder) {
      const cancel = await outstanding(current);
      if (cancel) operations.push(cancel);
      if (!canWrite()) throw changedError();
    }
    const result = await client.modifyRecords(operations, richDocumentZone, true);
    if (lease && result.records?.some((row) => row.serverErrorCode)) throw changedError();
    const reply = result.records?.[0];
    if (!reply || reply.serverErrorCode || reply.recordName !== name || reply.recordType !== type2 || !reply.recordChangeTag || reply.recordChangeTag === revision) throw changedError();
    const saved = await read(id);
    if (saved?.revision !== reply.recordChangeTag || saved.path !== path || !sameBytes(saved.body, current.body)) throw changedError(saved);
    return saved;
  }
  async function setArchived(id, revision, archived, archivedAt, canWrite, validate2 = async () => true) {
    const name = recordName(id);
    const current = await read(id);
    const nextArchived = Boolean(archived);
    const validTime = Number.isSafeInteger(archivedAt) && Number.isFinite(new Date(archivedAt).getTime());
    if (!revision || current?.revision !== revision || current.shared || current.archived === nextArchived || nextArchived && !validTime || !canWrite()) throw changedError(current);
    if (!await validate2() || !canWrite()) throw changedError(current);
    const path = !nextArchived && /^Archive\//iu.test(current.path || "") ? current.path.replace(/^Archive\//iu, "") : current.path;
    const fields = { archivedAt: nextArchived ? field("TIMESTAMP", archivedAt) : { value: null } };
    if (path !== current.path) fields.relativePath = field("STRING", path);
    checkSession();
    const operations = [{ operationType: "update", record: {
      recordName: name,
      recordType: type2,
      recordChangeTag: revision,
      fields
    } }];
    const cancel = await outstanding(current);
    if (cancel) operations.push(cancel);
    if (!canWrite()) throw changedError();
    const result = await client.modifyRecords(operations, richDocumentZone, true);
    const reply = result.records?.[0];
    if (!reply || reply.serverErrorCode || reply.recordName !== name || reply.recordType !== type2 || !reply.recordChangeTag || reply.recordChangeTag === revision) throw changedError();
    const saved = await read(id);
    if (saved?.revision !== reply.recordChangeTag || saved.archived !== nextArchived || saved.path !== path || !sameBytes(saved.body, current.body)) throw changedError(saved);
    return saved;
  }
  async function write(id, opened, bytes, folder, dates = {}) {
    const name = recordName(id);
    checkSession();
    const { modifiedAt = Date.now(), createdAt = modifiedAt, archivedAt = null, starred = false } = dates;
    const validTime = (value) => Number.isSafeInteger(value) && Number.isFinite(new Date(value).getTime());
    if (modifiedAt !== null && !validTime(modifiedAt) || !opened && !validTime(createdAt) || !opened && archivedAt !== null && !validTime(archivedAt)) {
      throw new TypeError("Expected valid rich note timestamps.");
    }
    if (!(bytes instanceof Uint8Array)) throw new TypeError("Expected canonical rich document bytes.");
    const body = Uint8Array.from(bytes);
    decodeDocument(body);
    if (opened && (opened.id !== id || opened.format !== "arbor.rich-text" || typeof opened.revision !== "string" || !opened.revision || !(opened.body instanceof Uint8Array))) throw new TypeError("Expected the opened rich note revision.");
    const base = opened && { revision: opened.revision, body: Uint8Array.from(opened.body) };
    const fingerprint = await digest2(body);
    checkSession();
    if (!opened) await client.ensureRecordZone(richDocumentZone);
    const current = await read(id);
    if (current && sameBytes(current.body, body)) return current;
    if (Boolean(current) !== Boolean(base) || base && (current.revision !== base.revision || !sameBytes(current.body, base.body))) {
      throw changedError(current, true);
    }
    const fields = {
      noteUUID: field("STRING", id),
      schemaEpoch: field("INT64", 2),
      contentFingerprint: field("STRING", fingerprint)
    };
    if (modifiedAt !== null) fields.modifiedAt = field("TIMESTAMP", modifiedAt);
    if (!opened) {
      fields.createdAt = field("TIMESTAMP", createdAt);
      if (starred === true) fields.isStarred = field("INT64", 1);
      if (folder) fields.relativePath = field("STRING", folder + "/" + name);
      if (archivedAt !== null) fields.archivedAt = field("TIMESTAMP", archivedAt);
    }
    if (body.length <= inlineLimit) {
      fields.bodyStorageRaw = field("STRING", "rich-v1-inline");
      fields.body = field("STRING", text.decode(body));
      if (opened) fields.bodyAsset = { value: null };
    } else {
      checkSession();
      fields.bodyStorageRaw = field("STRING", "rich-v1-asset");
      if (replica) {
        fields.bodyAsset = attachmentAssetField(new Blob([body]));
      } else {
        const result = await client.requestAssetUploads([{ recordName: name, recordType: type2, fieldName: "bodyAsset" }], richDocumentZone);
        const token = result?.tokens?.[0];
        if (token?.recordName !== name || token.fieldName !== "bodyAsset") throw new Error("Unexpected rich note upload token.");
        checkSession();
        const uploaded = await client.uploadAssetData(cloudKitAssetURL(token.url).href, new Blob([body]));
        fields.bodyAsset = attachmentAssetField(attachmentAssetValue(uploaded, body.length));
      }
      if (opened) fields.body = { value: null };
    }
    checkSession();
    const record = { recordName: name, recordType: type2, fields };
    if (base) record.recordChangeTag = base.revision;
    let failure, reply;
    try {
      const operations = [{ operationType: opened ? "update" : "create", record }];
      if (!opened && !folder && archivedAt === null && dates.filing) {
        operations.push(creationRequest(id, fingerprint, dates.filing));
      } else if (opened && dates.checkFiling) {
        const next = await outstanding(current, fingerprint, dates.filing);
        if (next) operations.push(next);
      }
      const result = await client.modifyRecords(operations, richDocumentZone, true);
      reply = result?.records?.[0];
      if (reply?.serverErrorCode) throw Object.assign(new Error(withCloudKitReason("iCloud rejected the rich note save (" + reply.serverErrorCode + ").", reply)), {
        code: reply.serverErrorCode,
        reason: reply.reason,
        retryAfter: reply.retryAfter
      });
    } catch (error) {
      if (cloudKitRetryDelay(error) !== null) throw error;
      failure = error;
    }
    const saved = await read(id);
    if (saved && sameBytes(saved.body, body)) {
      checkSession();
      const writtenHere = !failure && reply?.recordName === name && reply.recordType === type2 && reply.recordChangeTag === saved.revision;
      return { ...saved, writtenHere, createdHere: !opened && writtenHere };
    }
    if (opened && saved && saved.revision !== base.revision) {
      throw changedError(saved, failure?.code === "SERVER_RECORD_CHANGED");
    }
    throw failure || new Error("iCloud did not confirm the submitted rich note revision.");
  }
  return {
    read,
    readProposalBatch,
    changes,
    moveFolder,
    setArchived,
    create: (id, bytes, folder, dates) => write(id, null, bytes, folder, dates),
    save: (opened, bytes, dates) => write(opened.id, opened, bytes, void 0, dates)
  };
}

// web.mjs
function renderBody(element2, document2, safeHref) {
  const dom = element2.ownerDocument;
  const locations = /* @__PURE__ */ new WeakMap();
  let nextRun = 0;
  function renderRun(run) {
    const leaf = dom.createTextNode(run.text);
    locations.set(leaf, { runIndex: nextRun++, before: run.text });
    let node2 = leaf;
    function wrap2(tag) {
      const parent = dom.createElement(tag);
      parent.append(node2);
      node2 = parent;
    }
    const marks = run.marks || {};
    for (const [key2, tag] of [["bold", "strong"], ["italic", "em"], ["strike", "s"], ["underline", "u"], ["code", "code"]]) {
      if (marks[key2]) wrap2(tag);
    }
    if (marks.highlight) {
      wrap2("mark");
      node2.dataset.arborColor = marks.highlight;
    }
    if (marks.font) {
      wrap2("span");
      node2.dataset.arborFont = marks.font;
    }
    const href = marks.link && safeHref(marks.link);
    if (href) {
      wrap2("a");
      node2.setAttribute("href", href);
    }
    if (marks.link && !href) {
      wrap2("span");
      node2.dataset.arborInactiveLink = marks.link;
    }
    return node2;
  }
  function block(node2) {
    switch (node2.type) {
      case "paragraph":
      case "heading": {
        const el = dom.createElement(node2.type === "heading" ? "h" + node2.level : "p");
        for (const run of node2.runs) el.append(renderRun(run));
        el.style.whiteSpace = "pre-wrap";
        if (!el.textContent) el.append(dom.createElement("br"));
        return el;
      }
      case "codeBlock": {
        const el = dom.createElement("pre");
        const code2 = dom.createElement("code");
        code2.textContent = node2.text;
        if (node2.language) code2.dataset.language = node2.language;
        el.append(code2);
        return el;
      }
      case "quote": {
        const quote = dom.createElement("blockquote");
        for (const child of node2.blocks) quote.append(block(child));
        return quote;
      }
      case "list": {
        const list3 = dom.createElement(node2.kind === "ordered" ? "ol" : "ul");
        if (node2.start !== void 0) list3.start = node2.start;
        for (const item of node2.items) {
          const row = dom.createElement("li");
          if (node2.kind === "task") {
            const checkbox = dom.createElement("input");
            checkbox.type = "checkbox";
            checkbox.checked = item.checked;
            checkbox.disabled = true;
            row.append(checkbox);
          }
          for (const child of item.blocks) row.append(block(child));
          list3.append(row);
        }
        return list3;
      }
      case "attachment": {
        const el = dom.createElement("span");
        el.contentEditable = "false";
        el.dataset.attachmentId = node2.attachmentId;
        el.textContent = node2.label;
        el.setAttribute("aria-label", node2.label || "Attachment");
        return el;
      }
      default:
        throw new TypeError("Unsupported document block");
    }
  }
  const fragment = dom.createDocumentFragment();
  for (const node2 of document2.blocks) fragment.append(block(node2));
  element2.replaceChildren(fragment);
  return locations;
}

// node_modules/zwitch/index.js
var own = {}.hasOwnProperty;
function zwitch(key2, options) {
  const settings = options || {};
  function one2(value, ...parameters) {
    let fn = one2.invalid;
    const handlers = one2.handlers;
    if (value && own.call(value, key2)) {
      const id = String(value[key2]);
      fn = own.call(handlers, id) ? handlers[id] : one2.unknown;
    }
    if (fn) {
      return fn.call(this, value, ...parameters);
    }
  }
  one2.handlers = settings.handlers || {};
  one2.invalid = settings.invalid;
  one2.unknown = settings.unknown;
  return one2;
}

// node_modules/mdast-util-to-markdown/lib/configure.js
var own2 = {}.hasOwnProperty;
function configure(base, extension) {
  let index = -1;
  let key2;
  if (extension.extensions) {
    while (++index < extension.extensions.length) {
      configure(base, extension.extensions[index]);
    }
  }
  for (key2 in extension) {
    if (own2.call(extension, key2)) {
      switch (key2) {
        case "extensions": {
          break;
        }
        /* c8 ignore next 4 */
        case "unsafe": {
          list(base[key2], extension[key2]);
          break;
        }
        case "join": {
          list(base[key2], extension[key2]);
          break;
        }
        case "handlers": {
          map(base[key2], extension[key2]);
          break;
        }
        default: {
          base.options[key2] = extension[key2];
        }
      }
    }
  }
  return base;
}
function list(left, right) {
  if (right) {
    left.push(...right);
  }
}
function map(left, right) {
  if (right) {
    Object.assign(left, right);
  }
}

// node_modules/mdast-util-to-markdown/lib/handle/blockquote.js
function blockquote(node2, _, state, info) {
  const exit = state.enter("blockquote");
  const tracker = state.createTracker(info);
  tracker.move("> ");
  tracker.shift(2);
  const value = state.indentLines(
    state.containerFlow(node2, tracker.current()),
    map2
  );
  exit();
  return value;
}
function map2(line, _, blank) {
  return ">" + (blank ? "" : " ") + line;
}

// node_modules/mdast-util-to-markdown/lib/util/pattern-in-scope.js
function patternInScope(stack, pattern) {
  return listInScope(stack, pattern.inConstruct, true) && !listInScope(stack, pattern.notInConstruct, false);
}
function listInScope(stack, list3, none) {
  if (typeof list3 === "string") {
    list3 = [list3];
  }
  if (!list3 || list3.length === 0) {
    return none;
  }
  let index = -1;
  while (++index < list3.length) {
    if (stack.includes(list3[index])) {
      return true;
    }
  }
  return false;
}

// node_modules/mdast-util-to-markdown/lib/handle/break.js
function hardBreak(_, _1, state, info) {
  let index = -1;
  while (++index < state.unsafe.length) {
    if (state.unsafe[index].character === "\n" && patternInScope(state.stack, state.unsafe[index])) {
      return /[ \t]/.test(info.before) ? "" : " ";
    }
  }
  return "\\\n";
}

// node_modules/longest-streak/index.js
function longestStreak(value, substring) {
  const source = String(value);
  let index = source.indexOf(substring);
  let expected = index;
  let count = 0;
  let max = 0;
  if (typeof substring !== "string") {
    throw new TypeError("Expected substring");
  }
  while (index !== -1) {
    if (index === expected) {
      if (++count > max) {
        max = count;
      }
    } else {
      count = 1;
    }
    expected = index + substring.length;
    index = source.indexOf(substring, expected);
  }
  return max;
}

// node_modules/mdast-util-to-markdown/lib/util/format-code-as-indented.js
function formatCodeAsIndented(node2, state) {
  return Boolean(
    state.options.fences === false && node2.value && // If there’s no info…
    !node2.lang && // And there’s a non-whitespace character…
    /[^ \r\n]/.test(node2.value) && // And the value doesn’t start or end in a blank…
    !/^[\t ]*(?:[\r\n]|$)|(?:^|[\r\n])[\t ]*$/.test(node2.value)
  );
}

// node_modules/mdast-util-to-markdown/lib/util/check-fence.js
function checkFence(state) {
  const marker = state.options.fence || "`";
  if (marker !== "`" && marker !== "~") {
    throw new Error(
      "Cannot serialize code with `" + marker + "` for `options.fence`, expected `` ` `` or `~`"
    );
  }
  return marker;
}

// node_modules/mdast-util-to-markdown/lib/handle/code.js
function code(node2, _, state, info) {
  const marker = checkFence(state);
  const raw = node2.value || "";
  const suffix = marker === "`" ? "GraveAccent" : "Tilde";
  if (formatCodeAsIndented(node2, state)) {
    const exit2 = state.enter("codeIndented");
    const value2 = state.indentLines(raw, map3);
    exit2();
    return value2;
  }
  const tracker = state.createTracker(info);
  const sequence = marker.repeat(Math.max(longestStreak(raw, marker) + 1, 3));
  const exit = state.enter("codeFenced");
  let value = tracker.move(sequence);
  if (node2.lang) {
    const subexit = state.enter(`codeFencedLang${suffix}`);
    value += tracker.move(
      state.safe(node2.lang, {
        before: value,
        after: " ",
        encode: ["`"],
        ...tracker.current()
      })
    );
    subexit();
  }
  if (node2.lang && node2.meta) {
    const subexit = state.enter(`codeFencedMeta${suffix}`);
    value += tracker.move(" ");
    value += tracker.move(
      state.safe(node2.meta, {
        before: value,
        after: "\n",
        encode: ["`"],
        ...tracker.current()
      })
    );
    subexit();
  }
  value += tracker.move("\n");
  if (raw) {
    value += tracker.move(raw + "\n");
  }
  value += tracker.move(sequence);
  exit();
  return value;
}
function map3(line, _, blank) {
  return (blank ? "" : "    ") + line;
}

// node_modules/mdast-util-to-markdown/lib/util/check-quote.js
function checkQuote(state) {
  const marker = state.options.quote || '"';
  if (marker !== '"' && marker !== "'") {
    throw new Error(
      "Cannot serialize title with `" + marker + "` for `options.quote`, expected `\"`, or `'`"
    );
  }
  return marker;
}

// node_modules/mdast-util-to-markdown/lib/handle/definition.js
function definition(node2, _, state, info) {
  const quote = checkQuote(state);
  const suffix = quote === '"' ? "Quote" : "Apostrophe";
  const exit = state.enter("definition");
  let subexit = state.enter("label");
  const tracker = state.createTracker(info);
  let value = tracker.move("[");
  value += tracker.move(
    state.safe(state.associationId(node2), {
      before: value,
      after: "]",
      ...tracker.current()
    })
  );
  value += tracker.move("]: ");
  subexit();
  if (
    // If there’s no url, or…
    !node2.url || // If there are control characters or whitespace.
    /[\0- \u007F]/.test(node2.url)
  ) {
    subexit = state.enter("destinationLiteral");
    value += tracker.move("<");
    value += tracker.move(
      state.safe(node2.url, { before: value, after: ">", ...tracker.current() })
    );
    value += tracker.move(">");
  } else {
    subexit = state.enter("destinationRaw");
    value += tracker.move(
      state.safe(node2.url, {
        before: value,
        after: node2.title ? " " : "\n",
        ...tracker.current()
      })
    );
  }
  subexit();
  if (node2.title) {
    subexit = state.enter(`title${suffix}`);
    value += tracker.move(" " + quote);
    value += tracker.move(
      state.safe(node2.title, {
        before: value,
        after: quote,
        ...tracker.current()
      })
    );
    value += tracker.move(quote);
    subexit();
  }
  exit();
  return value;
}

// node_modules/mdast-util-to-markdown/lib/util/check-emphasis.js
function checkEmphasis(state) {
  const marker = state.options.emphasis || "*";
  if (marker !== "*" && marker !== "_") {
    throw new Error(
      "Cannot serialize emphasis with `" + marker + "` for `options.emphasis`, expected `*`, or `_`"
    );
  }
  return marker;
}

// node_modules/mdast-util-to-markdown/lib/util/encode-character-reference.js
function encodeCharacterReference(code2) {
  return "&#x" + code2.toString(16).toUpperCase() + ";";
}

// node_modules/micromark-util-character/index.js
var asciiAlpha = regexCheck(/[A-Za-z]/);
var asciiAlphanumeric = regexCheck(/[\dA-Za-z]/);
var asciiAtext = regexCheck(/[#-'*+\--9=?A-Z^-~]/);
var asciiDigit = regexCheck(/\d/);
var asciiHexDigit = regexCheck(/[\dA-Fa-f]/);
var asciiPunctuation = regexCheck(/[!-/:-@[-`{-~]/);
function markdownLineEndingOrSpace(code2) {
  return code2 !== null && (code2 < 0 || code2 === 32);
}
var unicodePunctuation = regexCheck(/\p{P}|\p{S}/u);
var unicodeWhitespace = regexCheck(/\s/);
function regexCheck(regex) {
  return check;
  function check(code2) {
    return code2 !== null && code2 > -1 && regex.test(String.fromCharCode(code2));
  }
}

// node_modules/micromark-util-classify-character/index.js
function classifyCharacter(code2) {
  if (code2 === null || markdownLineEndingOrSpace(code2) || unicodeWhitespace(code2)) {
    return 1;
  }
  if (unicodePunctuation(code2)) {
    return 2;
  }
}

// node_modules/mdast-util-to-markdown/lib/util/encode-info.js
function encodeInfo(outside, inside, marker) {
  const outsideKind = classifyCharacter(outside);
  const insideKind = classifyCharacter(inside);
  if (outsideKind === void 0) {
    return insideKind === void 0 ? (
      // Letter inside:
      // we have to encode *both* letters for `_` as it is looser.
      // it already forms for `*` (and GFMs `~`).
      marker === "_" ? { inside: true, outside: true } : { inside: false, outside: false }
    ) : insideKind === 1 ? (
      // Whitespace inside: encode both (letter, whitespace).
      { inside: true, outside: true }
    ) : (
      // Punctuation inside: encode outer (letter)
      { inside: false, outside: true }
    );
  }
  if (outsideKind === 1) {
    return insideKind === void 0 ? (
      // Letter inside: already forms.
      { inside: false, outside: false }
    ) : insideKind === 1 ? (
      // Whitespace inside: encode both (whitespace).
      { inside: true, outside: true }
    ) : (
      // Punctuation inside: already forms.
      { inside: false, outside: false }
    );
  }
  return insideKind === void 0 ? (
    // Letter inside: already forms.
    { inside: false, outside: false }
  ) : insideKind === 1 ? (
    // Whitespace inside: encode inner (whitespace).
    { inside: true, outside: false }
  ) : (
    // Punctuation inside: already forms.
    { inside: false, outside: false }
  );
}

// node_modules/mdast-util-to-markdown/lib/handle/emphasis.js
emphasis.peek = emphasisPeek;
function emphasis(node2, _, state, info) {
  const marker = checkEmphasis(state);
  const exit = state.enter("emphasis");
  const tracker = state.createTracker(info);
  const before = tracker.move(marker);
  let between2 = tracker.move(
    state.containerPhrasing(node2, {
      after: marker,
      before,
      ...tracker.current()
    })
  );
  const betweenHead = between2.charCodeAt(0);
  const open = encodeInfo(
    info.before.charCodeAt(info.before.length - 1),
    betweenHead,
    marker
  );
  if (open.inside) {
    between2 = encodeCharacterReference(betweenHead) + between2.slice(1);
  }
  const betweenTail = between2.charCodeAt(between2.length - 1);
  const close = encodeInfo(info.after.charCodeAt(0), betweenTail, marker);
  if (close.inside) {
    between2 = between2.slice(0, -1) + encodeCharacterReference(betweenTail);
  }
  const after = tracker.move(marker);
  exit();
  state.attentionEncodeSurroundingInfo = {
    after: close.outside,
    before: open.outside
  };
  return before + between2 + after;
}
function emphasisPeek(_, _1, state) {
  return state.options.emphasis || "*";
}

// node_modules/unist-util-is/lib/index.js
var convert = (
  // Note: overloads in JSDoc can’t yet use different `@template`s.
  /**
   * @type {(
   *   (<Condition extends string>(test: Condition) => (node: unknown, index?: number | null | undefined, parent?: Parent | null | undefined, context?: unknown) => node is Node & {type: Condition}) &
   *   (<Condition extends Props>(test: Condition) => (node: unknown, index?: number | null | undefined, parent?: Parent | null | undefined, context?: unknown) => node is Node & Condition) &
   *   (<Condition extends TestFunction>(test: Condition) => (node: unknown, index?: number | null | undefined, parent?: Parent | null | undefined, context?: unknown) => node is Node & Predicate<Condition, Node>) &
   *   ((test?: null | undefined) => (node?: unknown, index?: number | null | undefined, parent?: Parent | null | undefined, context?: unknown) => node is Node) &
   *   ((test?: Test) => Check)
   * )}
   */
  /**
   * @param {Test} [test]
   * @returns {Check}
   */
  (function(test) {
    if (test === null || test === void 0) {
      return ok;
    }
    if (typeof test === "function") {
      return castFactory(test);
    }
    if (typeof test === "object") {
      return Array.isArray(test) ? anyFactory(test) : (
        // Cast because `ReadonlyArray` goes into the above but `isArray`
        // narrows to `Array`.
        propertiesFactory(
          /** @type {Props} */
          test
        )
      );
    }
    if (typeof test === "string") {
      return typeFactory(test);
    }
    throw new Error("Expected function, string, or object as test");
  })
);
function anyFactory(tests) {
  const checks = [];
  let index = -1;
  while (++index < tests.length) {
    checks[index] = convert(tests[index]);
  }
  return castFactory(any);
  function any(...parameters) {
    let index2 = -1;
    while (++index2 < checks.length) {
      if (checks[index2].apply(this, parameters)) return true;
    }
    return false;
  }
}
function propertiesFactory(check) {
  const checkAsRecord = (
    /** @type {Record<string, unknown>} */
    check
  );
  return castFactory(all2);
  function all2(node2) {
    const nodeAsRecord = (
      /** @type {Record<string, unknown>} */
      /** @type {unknown} */
      node2
    );
    let key2;
    for (key2 in check) {
      if (nodeAsRecord[key2] !== checkAsRecord[key2]) return false;
    }
    return true;
  }
}
function typeFactory(check) {
  return castFactory(type3);
  function type3(node2) {
    return node2 && node2.type === check;
  }
}
function castFactory(testFunction) {
  return check;
  function check(value, index, parent) {
    return Boolean(
      looksLikeANode(value) && testFunction.call(
        this,
        value,
        typeof index === "number" ? index : void 0,
        parent || void 0
      )
    );
  }
}
function ok() {
  return true;
}
function looksLikeANode(value) {
  return value !== null && typeof value === "object" && "type" in value;
}

// node_modules/unist-util-visit-parents/lib/color.js
function color(d) {
  return d;
}

// node_modules/unist-util-visit-parents/lib/index.js
var empty = [];
var CONTINUE = true;
var EXIT = false;
var SKIP = "skip";
function visitParents(tree, testOrEnterOrVisitors, enterOrVisitorsOrReverse, reverse) {
  if (!tree || typeof tree !== "object") {
    throw new Error("Unexpected value `" + tree + "` for `tree`, expected node");
  }
  let preorder = true;
  let check;
  let visitors;
  let enter;
  let exit;
  if (typeof enterOrVisitorsOrReverse === "function" || enterOrVisitorsOrReverse && typeof enterOrVisitorsOrReverse === "object") {
    check = /** @type {Test} */
    testOrEnterOrVisitors;
    visitors = enterOrVisitorsOrReverse;
    if (reverse) preorder = false;
  } else {
    visitors = /** @type {Visitors | Visitor} */
    testOrEnterOrVisitors;
    if (enterOrVisitorsOrReverse) preorder = false;
  }
  if (typeof visitors === "function") {
    enter = visitors;
  } else if (visitors && typeof visitors === "object") {
    if (visitors.enter === null || visitors.enter === void 0) {
    } else if (typeof visitors.enter === "function") {
      enter = visitors.enter;
    } else {
      throw new Error(
        "Unexpected value `" + visitors.enter + "` for `visitors.enter`, expected optional visitor"
      );
    }
    if (typeof visitors.exit === "function") {
      exit = visitors.exit;
    } else {
      throw new Error(
        "Unexpected value `" + visitors.exit + "` for `visitors.exit`, expected visitor (pass a visitor directly if you only want an enter visitor)"
      );
    }
  } else {
    throw new Error(
      "Unexpected value `" + visitors + "` for `enter` or `visitors`, expected visitor or object with visitors"
    );
  }
  const is2 = convert(check);
  const step = preorder ? 1 : -1;
  factory(tree, void 0, [])();
  function factory(node2, index, parents) {
    const value = (
      /** @type {Record<string, unknown>} */
      node2 && typeof node2 === "object" ? node2 : {}
    );
    if (typeof value.type === "string") {
      const name = (
        // `hast`
        typeof value.tagName === "string" ? value.tagName : (
          // `xast`
          typeof value.name === "string" ? value.name : void 0
        )
      );
      Object.defineProperty(visit2, "name", {
        value: "node (" + color(node2.type + (name ? "<" + name + ">" : "")) + ")"
      });
    }
    return visit2;
    function visit2() {
      const matches = !check || is2(node2, index, parents[parents.length - 1] || void 0);
      let result = empty;
      if (enter && matches) {
        result = toResult(enter(node2, parents, index));
        if (result[0] === EXIT) {
          return result;
        }
      }
      if ("children" in node2 && node2.children) {
        const nodeAsParent = (
          /** @type {UnistParent} */
          node2
        );
        if (nodeAsParent.children && result[0] !== SKIP) {
          let offset = (preorder ? -1 : nodeAsParent.children.length) + step;
          const grandparents = [...parents, nodeAsParent];
          while (offset > -1 && offset < nodeAsParent.children.length) {
            const child = nodeAsParent.children[offset];
            const subresult = factory(child, offset, grandparents)();
            if (subresult[0] === EXIT) {
              return subresult;
            }
            offset = typeof subresult[1] === "number" ? subresult[1] : offset + step;
          }
        }
      }
      if (exit && matches) {
        const exitResult = toResult(exit(node2, parents, index));
        if (exitResult[0] === SKIP) {
          throw new Error(
            "Unexpected value `" + exitResult[0] + "` from `exit`, expected `CONTINUE`, `EXIT`, index, or nothing"
          );
        }
        if (exitResult[0] === EXIT || typeof exitResult[1] === "number") {
          return exitResult;
        }
      }
      return result;
    }
  }
}
function toResult(value) {
  if (Array.isArray(value)) {
    return value;
  }
  if (typeof value === "number") {
    return [CONTINUE, value];
  }
  return value === null || value === void 0 ? empty : [value];
}

// node_modules/unist-util-visit/lib/index.js
function visit(tree, testOrEnterOrVisitors, enterOrVisitorsOrReverse, maybeReverse) {
  let check;
  let visitors;
  let reverse;
  if (typeof enterOrVisitorsOrReverse === "function" || enterOrVisitorsOrReverse && typeof enterOrVisitorsOrReverse === "object") {
    check = /** @type {Test} */
    testOrEnterOrVisitors;
    visitors = enterOrVisitorsOrReverse;
    reverse = maybeReverse;
  } else {
    visitors = /** @type {Visitor | Visitors} */
    testOrEnterOrVisitors;
    reverse = enterOrVisitorsOrReverse;
  }
  if (typeof visitors === "function") {
    visitParents(tree, check, wrap(visitors), reverse);
  } else {
    visitParents(tree, check, wrapVisitors(visitors), reverse);
  }
}
function wrapVisitors(visitors) {
  if (!visitors || typeof visitors !== "object") return visitors;
  return {
    enter: typeof visitors.enter === "function" ? wrap(visitors.enter) : visitors.enter,
    exit: typeof visitors.exit === "function" ? wrap(visitors.exit) : visitors.exit
  };
}
function wrap(visitor) {
  return overload;
  function overload(node2, parents, index) {
    return visitor(node2, index, parents[parents.length - 1]);
  }
}

// node_modules/mdast-util-to-string/lib/index.js
var emptyOptions = {};
function toString(value, options) {
  const settings = options || emptyOptions;
  const includeImageAlt = typeof settings.includeImageAlt === "boolean" ? settings.includeImageAlt : true;
  const includeHtml = typeof settings.includeHtml === "boolean" ? settings.includeHtml : true;
  return one(value, includeImageAlt, includeHtml);
}
function one(value, includeImageAlt, includeHtml) {
  if (node(value)) {
    if ("value" in value) {
      return value.type === "html" && !includeHtml ? "" : value.value;
    }
    if (includeImageAlt && "alt" in value && value.alt) {
      return value.alt;
    }
    if ("children" in value) {
      return all(value.children, includeImageAlt, includeHtml);
    }
  }
  if (Array.isArray(value)) {
    return all(value, includeImageAlt, includeHtml);
  }
  return "";
}
function all(values, includeImageAlt, includeHtml) {
  const result = [];
  let index = -1;
  while (++index < values.length) {
    result[index] = one(values[index], includeImageAlt, includeHtml);
  }
  return result.join("");
}
function node(value) {
  return Boolean(value && typeof value === "object");
}

// node_modules/mdast-util-to-markdown/lib/util/format-heading-as-setext.js
function formatHeadingAsSetext(node2, state) {
  let literalWithBreak = false;
  visit(node2, function(node3) {
    if ("value" in node3 && /\r?\n|\r/.test(node3.value) || node3.type === "break") {
      literalWithBreak = true;
      return EXIT;
    }
  });
  return Boolean(
    (!node2.depth || node2.depth < 3) && toString(node2) && (state.options.setext || literalWithBreak)
  );
}

// node_modules/mdast-util-to-markdown/lib/handle/heading.js
function heading(node2, _, state, info) {
  const rank = Math.max(Math.min(6, node2.depth || 1), 1);
  const tracker = state.createTracker(info);
  if (formatHeadingAsSetext(node2, state)) {
    const exit2 = state.enter("headingSetext");
    const subexit2 = state.enter("phrasing");
    const value2 = state.containerPhrasing(node2, {
      ...tracker.current(),
      before: "\n",
      after: "\n"
    });
    subexit2();
    exit2();
    return value2 + "\n" + (rank === 1 ? "=" : "-").repeat(
      // The whole size…
      value2.length - // Minus the position of the character after the last EOL (or
      // 0 if there is none)…
      (Math.max(value2.lastIndexOf("\r"), value2.lastIndexOf("\n")) + 1)
    );
  }
  const sequence = "#".repeat(rank);
  const exit = state.enter("headingAtx");
  const subexit = state.enter("phrasing");
  tracker.move(sequence + " ");
  let value = state.containerPhrasing(node2, {
    before: "# ",
    after: "\n",
    ...tracker.current()
  });
  if (/^[\t ]/.test(value)) {
    value = encodeCharacterReference(value.charCodeAt(0)) + value.slice(1);
  }
  value = value ? sequence + " " + value : sequence;
  if (state.options.closeAtx) {
    value += " " + sequence;
  }
  subexit();
  exit();
  return value;
}

// node_modules/mdast-util-to-markdown/lib/handle/html.js
html.peek = htmlPeek;
function html(node2) {
  return node2.value || "";
}
function htmlPeek() {
  return "<";
}

// node_modules/mdast-util-to-markdown/lib/handle/image.js
image.peek = imagePeek;
function image(node2, _, state, info) {
  const quote = checkQuote(state);
  const suffix = quote === '"' ? "Quote" : "Apostrophe";
  const exit = state.enter("image");
  let subexit = state.enter("label");
  const tracker = state.createTracker(info);
  let value = tracker.move("![");
  value += tracker.move(
    state.safe(node2.alt, { before: value, after: "]", ...tracker.current() })
  );
  value += tracker.move("](");
  subexit();
  if (
    // If there’s no url but there is a title…
    !node2.url && node2.title || // If there are control characters or whitespace.
    /[\0- \u007F]/.test(node2.url)
  ) {
    subexit = state.enter("destinationLiteral");
    value += tracker.move("<");
    value += tracker.move(
      state.safe(node2.url, { before: value, after: ">", ...tracker.current() })
    );
    value += tracker.move(">");
  } else {
    subexit = state.enter("destinationRaw");
    value += tracker.move(
      state.safe(node2.url, {
        before: value,
        after: node2.title ? " " : ")",
        ...tracker.current()
      })
    );
  }
  subexit();
  if (node2.title) {
    subexit = state.enter(`title${suffix}`);
    value += tracker.move(" " + quote);
    value += tracker.move(
      state.safe(node2.title, {
        before: value,
        after: quote,
        ...tracker.current()
      })
    );
    value += tracker.move(quote);
    subexit();
  }
  value += tracker.move(")");
  exit();
  return value;
}
function imagePeek() {
  return "!";
}

// node_modules/mdast-util-to-markdown/lib/handle/image-reference.js
imageReference.peek = imageReferencePeek;
function imageReference(node2, _, state, info) {
  const type3 = node2.referenceType;
  const exit = state.enter("imageReference");
  let subexit = state.enter("label");
  const tracker = state.createTracker(info);
  let value = tracker.move("![");
  const alt = state.safe(node2.alt, {
    before: value,
    after: "]",
    ...tracker.current()
  });
  value += tracker.move(alt + "][");
  subexit();
  const stack = state.stack;
  state.stack = [];
  subexit = state.enter("reference");
  const reference = state.safe(state.associationId(node2), {
    before: value,
    after: "]",
    ...tracker.current()
  });
  subexit();
  state.stack = stack;
  exit();
  if (type3 === "full" || !alt || alt !== reference) {
    value += tracker.move(reference + "]");
  } else if (type3 === "shortcut") {
    value = value.slice(0, -1);
  } else {
    value += tracker.move("]");
  }
  return value;
}
function imageReferencePeek() {
  return "!";
}

// node_modules/mdast-util-to-markdown/lib/handle/inline-code.js
inlineCode.peek = inlineCodePeek;
function inlineCode(node2, _, state) {
  let value = node2.value || "";
  let sequence = "`";
  let index = -1;
  while (new RegExp("(^|[^`])" + sequence + "([^`]|$)").test(value)) {
    sequence += "`";
  }
  if (/[^ \r\n]/.test(value) && (/^[ \r\n]/.test(value) && /[ \r\n]$/.test(value) || /^`|`$/.test(value))) {
    value = " " + value + " ";
  }
  while (++index < state.unsafe.length) {
    const pattern = state.unsafe[index];
    const expression = state.compilePattern(pattern);
    let match;
    if (!pattern.atBreak) continue;
    while (match = expression.exec(value)) {
      let position = match.index;
      if (value.charCodeAt(position) === 10 && value.charCodeAt(position - 1) === 13) {
        position--;
      }
      value = value.slice(0, position) + " " + value.slice(match.index + 1);
    }
  }
  return sequence + value + sequence;
}
function inlineCodePeek() {
  return "`";
}

// node_modules/mdast-util-to-markdown/lib/util/format-link-as-autolink.js
function formatLinkAsAutolink(node2, state) {
  const raw = toString(node2);
  return Boolean(
    !state.options.resourceLink && // If there’s a url…
    node2.url && // And there’s a no title…
    !node2.title && // And the content of `node` is a single text node…
    node2.children && node2.children.length === 1 && node2.children[0].type === "text" && // And if the url is the same as the content…
    (raw === node2.url || "mailto:" + raw === node2.url) && // And that starts w/ a protocol…
    /^[a-z][a-z+.-]+:/i.test(node2.url) && // And that doesn’t contain ASCII control codes (character escapes and
    // references don’t work), space, or angle brackets…
    !/[\0- <>\u007F]/.test(node2.url)
  );
}

// node_modules/mdast-util-to-markdown/lib/handle/link.js
link.peek = linkPeek;
function link(node2, _, state, info) {
  const quote = checkQuote(state);
  const suffix = quote === '"' ? "Quote" : "Apostrophe";
  const tracker = state.createTracker(info);
  let exit;
  let subexit;
  if (formatLinkAsAutolink(node2, state)) {
    const stack = state.stack;
    state.stack = [];
    exit = state.enter("autolink");
    let value2 = tracker.move("<");
    value2 += tracker.move(
      state.containerPhrasing(node2, {
        before: value2,
        after: ">",
        ...tracker.current()
      })
    );
    value2 += tracker.move(">");
    exit();
    state.stack = stack;
    return value2;
  }
  exit = state.enter("link");
  subexit = state.enter("label");
  let value = tracker.move("[");
  value += tracker.move(
    state.containerPhrasing(node2, {
      before: value,
      after: "](",
      ...tracker.current()
    })
  );
  value += tracker.move("](");
  subexit();
  if (
    // If there’s no url but there is a title…
    !node2.url && node2.title || // If there are control characters or whitespace.
    /[\0- \u007F]/.test(node2.url)
  ) {
    subexit = state.enter("destinationLiteral");
    value += tracker.move("<");
    value += tracker.move(
      state.safe(node2.url, { before: value, after: ">", ...tracker.current() })
    );
    value += tracker.move(">");
  } else {
    subexit = state.enter("destinationRaw");
    value += tracker.move(
      state.safe(node2.url, {
        before: value,
        after: node2.title ? " " : ")",
        ...tracker.current()
      })
    );
  }
  subexit();
  if (node2.title) {
    subexit = state.enter(`title${suffix}`);
    value += tracker.move(" " + quote);
    value += tracker.move(
      state.safe(node2.title, {
        before: value,
        after: quote,
        ...tracker.current()
      })
    );
    value += tracker.move(quote);
    subexit();
  }
  value += tracker.move(")");
  exit();
  return value;
}
function linkPeek(node2, _, state) {
  return formatLinkAsAutolink(node2, state) ? "<" : "[";
}

// node_modules/mdast-util-to-markdown/lib/handle/link-reference.js
linkReference.peek = linkReferencePeek;
function linkReference(node2, _, state, info) {
  const type3 = node2.referenceType;
  const exit = state.enter("linkReference");
  let subexit = state.enter("label");
  const tracker = state.createTracker(info);
  let value = tracker.move("[");
  const text4 = state.containerPhrasing(node2, {
    before: value,
    after: "]",
    ...tracker.current()
  });
  value += tracker.move(text4 + "][");
  subexit();
  const stack = state.stack;
  state.stack = [];
  subexit = state.enter("reference");
  const reference = state.safe(state.associationId(node2), {
    before: value,
    after: "]",
    ...tracker.current()
  });
  subexit();
  state.stack = stack;
  exit();
  if (type3 === "full" || !text4 || text4 !== reference) {
    value += tracker.move(reference + "]");
  } else if (type3 === "shortcut") {
    value = value.slice(0, -1);
  } else {
    value += tracker.move("]");
  }
  return value;
}
function linkReferencePeek() {
  return "[";
}

// node_modules/mdast-util-to-markdown/lib/util/check-bullet.js
function checkBullet(state) {
  const marker = state.options.bullet || "*";
  if (marker !== "*" && marker !== "+" && marker !== "-") {
    throw new Error(
      "Cannot serialize items with `" + marker + "` for `options.bullet`, expected `*`, `+`, or `-`"
    );
  }
  return marker;
}

// node_modules/mdast-util-to-markdown/lib/util/check-bullet-other.js
function checkBulletOther(state) {
  const bullet = checkBullet(state);
  const bulletOther = state.options.bulletOther;
  if (!bulletOther) {
    return bullet === "*" ? "-" : "*";
  }
  if (bulletOther !== "*" && bulletOther !== "+" && bulletOther !== "-") {
    throw new Error(
      "Cannot serialize items with `" + bulletOther + "` for `options.bulletOther`, expected `*`, `+`, or `-`"
    );
  }
  if (bulletOther === bullet) {
    throw new Error(
      "Expected `bullet` (`" + bullet + "`) and `bulletOther` (`" + bulletOther + "`) to be different"
    );
  }
  return bulletOther;
}

// node_modules/mdast-util-to-markdown/lib/util/check-bullet-ordered.js
function checkBulletOrdered(state) {
  const marker = state.options.bulletOrdered || ".";
  if (marker !== "." && marker !== ")") {
    throw new Error(
      "Cannot serialize items with `" + marker + "` for `options.bulletOrdered`, expected `.` or `)`"
    );
  }
  return marker;
}

// node_modules/mdast-util-to-markdown/lib/util/check-rule.js
function checkRule(state) {
  const marker = state.options.rule || "*";
  if (marker !== "*" && marker !== "-" && marker !== "_") {
    throw new Error(
      "Cannot serialize rules with `" + marker + "` for `options.rule`, expected `*`, `-`, or `_`"
    );
  }
  return marker;
}

// node_modules/mdast-util-to-markdown/lib/handle/list.js
function list2(node2, parent, state, info) {
  const exit = state.enter("list");
  const bulletCurrent = state.bulletCurrent;
  let bullet = node2.ordered ? checkBulletOrdered(state) : checkBullet(state);
  const bulletOther = node2.ordered ? bullet === "." ? ")" : "." : checkBulletOther(state);
  let useDifferentMarker = parent && state.bulletLastUsed ? bullet === state.bulletLastUsed : false;
  if (!node2.ordered) {
    const firstListItem = node2.children ? node2.children[0] : void 0;
    if (
      // Bullet could be used as a thematic break marker:
      (bullet === "*" || bullet === "-") && // Empty first list item:
      firstListItem && (!firstListItem.children || !firstListItem.children[0]) && // Directly in two other list items:
      state.stack[state.stack.length - 1] === "list" && state.stack[state.stack.length - 2] === "listItem" && state.stack[state.stack.length - 3] === "list" && state.stack[state.stack.length - 4] === "listItem" && // That are each the first child.
      state.indexStack[state.indexStack.length - 1] === 0 && state.indexStack[state.indexStack.length - 2] === 0 && state.indexStack[state.indexStack.length - 3] === 0
    ) {
      useDifferentMarker = true;
    }
    if (checkRule(state) === bullet && firstListItem) {
      let index = -1;
      while (++index < node2.children.length) {
        const item = node2.children[index];
        if (item && item.type === "listItem" && item.children && item.children[0] && item.children[0].type === "thematicBreak") {
          useDifferentMarker = true;
          break;
        }
      }
    }
  }
  if (useDifferentMarker) {
    bullet = bulletOther;
  }
  state.bulletCurrent = bullet;
  const value = state.containerFlow(node2, info);
  state.bulletLastUsed = bullet;
  state.bulletCurrent = bulletCurrent;
  exit();
  return value;
}

// node_modules/mdast-util-to-markdown/lib/util/check-list-item-indent.js
function checkListItemIndent(state) {
  const style = state.options.listItemIndent || "one";
  if (style !== "tab" && style !== "one" && style !== "mixed") {
    throw new Error(
      "Cannot serialize items with `" + style + "` for `options.listItemIndent`, expected `tab`, `one`, or `mixed`"
    );
  }
  return style;
}

// node_modules/mdast-util-to-markdown/lib/handle/list-item.js
function listItem(node2, parent, state, info) {
  const listItemIndent = checkListItemIndent(state);
  let bullet = state.bulletCurrent || checkBullet(state);
  if (parent && parent.type === "list" && parent.ordered) {
    bullet = (typeof parent.start === "number" && parent.start > -1 ? parent.start : 1) + (state.options.incrementListMarker === false ? 0 : parent.children.indexOf(node2)) + bullet;
  }
  let size = bullet.length + 1;
  if (listItemIndent === "tab" || listItemIndent === "mixed" && (parent && parent.type === "list" && parent.spread || node2.spread)) {
    size = Math.ceil(size / 4) * 4;
  }
  const tracker = state.createTracker(info);
  tracker.move(bullet + " ".repeat(size - bullet.length));
  tracker.shift(size);
  const exit = state.enter("listItem");
  const value = state.indentLines(
    state.containerFlow(node2, tracker.current()),
    map4
  );
  exit();
  return value;
  function map4(line, index, blank) {
    if (index) {
      return (blank ? "" : " ".repeat(size)) + line;
    }
    return (blank ? bullet : bullet + " ".repeat(size - bullet.length)) + line;
  }
}

// node_modules/mdast-util-to-markdown/lib/handle/paragraph.js
function paragraph(node2, _, state, info) {
  const exit = state.enter("paragraph");
  const subexit = state.enter("phrasing");
  const value = state.containerPhrasing(node2, info);
  subexit();
  exit();
  return value;
}

// node_modules/mdast-util-phrasing/lib/index.js
var phrasing = (
  /** @type {(node?: unknown) => node is Exclude<PhrasingContent, Html>} */
  convert([
    "break",
    "delete",
    "emphasis",
    // To do: next major: removed since footnotes were added to GFM.
    "footnote",
    "footnoteReference",
    "image",
    "imageReference",
    "inlineCode",
    // Enabled by `mdast-util-math`:
    "inlineMath",
    "link",
    "linkReference",
    // Enabled by `mdast-util-mdx`:
    "mdxJsxTextElement",
    // Enabled by `mdast-util-mdx`:
    "mdxTextExpression",
    "strong",
    "text",
    // Enabled by `mdast-util-directive`:
    "textDirective"
  ])
);

// node_modules/mdast-util-to-markdown/lib/handle/root.js
function root(node2, _, state, info) {
  const hasPhrasing = node2.children.some(function(d) {
    return phrasing(d);
  });
  const container = hasPhrasing ? state.containerPhrasing : state.containerFlow;
  return container.call(state, node2, info);
}

// node_modules/mdast-util-to-markdown/lib/util/check-strong.js
function checkStrong(state) {
  const marker = state.options.strong || "*";
  if (marker !== "*" && marker !== "_") {
    throw new Error(
      "Cannot serialize strong with `" + marker + "` for `options.strong`, expected `*`, or `_`"
    );
  }
  return marker;
}

// node_modules/mdast-util-to-markdown/lib/handle/strong.js
strong.peek = strongPeek;
function strong(node2, _, state, info) {
  const marker = checkStrong(state);
  const exit = state.enter("strong");
  const tracker = state.createTracker(info);
  const before = tracker.move(marker + marker);
  let between2 = tracker.move(
    state.containerPhrasing(node2, {
      after: marker,
      before,
      ...tracker.current()
    })
  );
  const betweenHead = between2.charCodeAt(0);
  const open = encodeInfo(
    info.before.charCodeAt(info.before.length - 1),
    betweenHead,
    marker
  );
  if (open.inside) {
    between2 = encodeCharacterReference(betweenHead) + between2.slice(1);
  }
  const betweenTail = between2.charCodeAt(between2.length - 1);
  const close = encodeInfo(info.after.charCodeAt(0), betweenTail, marker);
  if (close.inside) {
    between2 = between2.slice(0, -1) + encodeCharacterReference(betweenTail);
  }
  const after = tracker.move(marker + marker);
  exit();
  state.attentionEncodeSurroundingInfo = {
    after: close.outside,
    before: open.outside
  };
  return before + between2 + after;
}
function strongPeek(_, _1, state) {
  return state.options.strong || "*";
}

// node_modules/mdast-util-to-markdown/lib/handle/text.js
function text2(node2, _, state, info) {
  return state.safe(node2.value, info);
}

// node_modules/mdast-util-to-markdown/lib/util/check-rule-repetition.js
function checkRuleRepetition(state) {
  const repetition = state.options.ruleRepetition || 3;
  if (repetition < 3) {
    throw new Error(
      "Cannot serialize rules with repetition `" + repetition + "` for `options.ruleRepetition`, expected `3` or more"
    );
  }
  return repetition;
}

// node_modules/mdast-util-to-markdown/lib/handle/thematic-break.js
function thematicBreak(_, _1, state) {
  const value = (checkRule(state) + (state.options.ruleSpaces ? " " : "")).repeat(checkRuleRepetition(state));
  return state.options.ruleSpaces ? value.slice(0, -1) : value;
}

// node_modules/mdast-util-to-markdown/lib/handle/index.js
var handle = {
  blockquote,
  break: hardBreak,
  code,
  definition,
  emphasis,
  hardBreak,
  heading,
  html,
  image,
  imageReference,
  inlineCode,
  link,
  linkReference,
  list: list2,
  listItem,
  paragraph,
  root,
  strong,
  text: text2,
  thematicBreak
};

// node_modules/mdast-util-to-markdown/lib/join.js
var join = [joinDefaults];
function joinDefaults(left, right, parent, state) {
  if (right.type === "code" && formatCodeAsIndented(right, state) && (left.type === "list" || left.type === right.type && formatCodeAsIndented(left, state))) {
    return false;
  }
  if ("spread" in parent && typeof parent.spread === "boolean") {
    if (left.type === "paragraph" && // Two paragraphs.
    (left.type === right.type || right.type === "definition" || // Paragraph followed by a setext heading.
    right.type === "heading" && formatHeadingAsSetext(right, state))) {
      return;
    }
    return parent.spread ? 1 : 0;
  }
}

// node_modules/mdast-util-to-markdown/lib/unsafe.js
var fullPhrasingSpans = [
  "autolink",
  "destinationLiteral",
  "destinationRaw",
  "reference",
  "titleQuote",
  "titleApostrophe"
];
var unsafe = [
  { character: "	", after: "[\\r\\n]", inConstruct: "phrasing" },
  { character: "	", before: "[\\r\\n]", inConstruct: "phrasing" },
  {
    character: "	",
    inConstruct: ["codeFencedLangGraveAccent", "codeFencedLangTilde"]
  },
  {
    character: "\r",
    inConstruct: [
      "codeFencedLangGraveAccent",
      "codeFencedLangTilde",
      "codeFencedMetaGraveAccent",
      "codeFencedMetaTilde",
      "destinationLiteral",
      "headingAtx"
    ]
  },
  {
    character: "\n",
    inConstruct: [
      "codeFencedLangGraveAccent",
      "codeFencedLangTilde",
      "codeFencedMetaGraveAccent",
      "codeFencedMetaTilde",
      "destinationLiteral",
      "headingAtx"
    ]
  },
  { character: " ", after: "[\\r\\n]", inConstruct: "phrasing" },
  { character: " ", before: "[\\r\\n]", inConstruct: "phrasing" },
  {
    character: " ",
    inConstruct: ["codeFencedLangGraveAccent", "codeFencedLangTilde"]
  },
  // An exclamation mark can start an image, if it is followed by a link or
  // a link reference.
  {
    character: "!",
    after: "\\[",
    inConstruct: "phrasing",
    notInConstruct: fullPhrasingSpans
  },
  // A quote can break out of a title.
  { character: '"', inConstruct: "titleQuote" },
  // A number sign could start an ATX heading if it starts a line.
  { atBreak: true, character: "#" },
  { character: "#", inConstruct: "headingAtx", after: "(?:[\r\n]|$)" },
  // Dollar sign and percentage are not used in markdown.
  // An ampersand could start a character reference.
  { character: "&", after: "[#A-Za-z]", inConstruct: "phrasing" },
  // An apostrophe can break out of a title.
  { character: "'", inConstruct: "titleApostrophe" },
  // A left paren could break out of a destination raw.
  { character: "(", inConstruct: "destinationRaw" },
  // A left paren followed by `]` could make something into a link or image.
  {
    before: "\\]",
    character: "(",
    inConstruct: "phrasing",
    notInConstruct: fullPhrasingSpans
  },
  // A right paren could start a list item or break out of a destination
  // raw.
  { atBreak: true, before: "\\d+", character: ")" },
  { character: ")", inConstruct: "destinationRaw" },
  // An asterisk can start thematic breaks, list items, emphasis, strong.
  { atBreak: true, character: "*", after: "(?:[ 	\r\n*])" },
  { character: "*", inConstruct: "phrasing", notInConstruct: fullPhrasingSpans },
  // A plus sign could start a list item.
  { atBreak: true, character: "+", after: "(?:[ 	\r\n])" },
  // A dash can start thematic breaks, list items, and setext heading
  // underlines.
  { atBreak: true, character: "-", after: "(?:[ 	\r\n-])" },
  // A dot could start a list item.
  { atBreak: true, before: "\\d+", character: ".", after: "(?:[ 	\r\n]|$)" },
  // Slash, colon, and semicolon are not used in markdown for constructs.
  // A less than can start html (flow or text) or an autolink.
  // HTML could start with an exclamation mark (declaration, cdata, comment),
  // slash (closing tag), question mark (instruction), or a letter (tag).
  // An autolink also starts with a letter.
  // Finally, it could break out of a destination literal.
  { atBreak: true, character: "<", after: "[!/?A-Za-z]" },
  {
    character: "<",
    after: "[!/?A-Za-z]",
    inConstruct: "phrasing",
    notInConstruct: fullPhrasingSpans
  },
  { character: "<", inConstruct: "destinationLiteral" },
  // An equals to can start setext heading underlines.
  { atBreak: true, character: "=" },
  // A greater than can start block quotes and it can break out of a
  // destination literal.
  { atBreak: true, character: ">" },
  { character: ">", inConstruct: "destinationLiteral" },
  // Question mark and at sign are not used in markdown for constructs.
  // A left bracket can start definitions, references, labels,
  { atBreak: true, character: "[" },
  { character: "[", inConstruct: "phrasing", notInConstruct: fullPhrasingSpans },
  { character: "[", inConstruct: ["label", "reference"] },
  // A backslash can start an escape (when followed by punctuation) or a
  // hard break (when followed by an eol).
  // Note: typical escapes are handled in `safe`!
  { character: "\\", after: "[\\r\\n]", inConstruct: "phrasing" },
  // A right bracket can exit labels.
  { character: "]", inConstruct: ["label", "reference"] },
  // Caret is not used in markdown for constructs.
  // An underscore can start emphasis, strong, or a thematic break.
  { atBreak: true, character: "_" },
  { character: "_", inConstruct: "phrasing", notInConstruct: fullPhrasingSpans },
  // A grave accent can start code (fenced or text), or it can break out of
  // a grave accent code fence.
  { atBreak: true, character: "`" },
  {
    character: "`",
    inConstruct: ["codeFencedLangGraveAccent", "codeFencedMetaGraveAccent"]
  },
  { character: "`", inConstruct: "phrasing", notInConstruct: fullPhrasingSpans },
  // Left brace, vertical bar, right brace are not used in markdown for
  // constructs.
  // A tilde can start code (fenced).
  { atBreak: true, character: "~" }
];

// node_modules/decode-named-character-reference/index.dom.js
var element = document.createElement("i");
function decodeNamedCharacterReference(value) {
  const characterReference = "&" + value + ";";
  element.innerHTML = characterReference;
  const character = element.textContent;
  if (character.charCodeAt(character.length - 1) === 59 && value !== "semi") {
    return false;
  }
  return character === characterReference ? false : character;
}

// node_modules/micromark-util-decode-numeric-character-reference/index.js
function decodeNumericCharacterReference(value, base) {
  const code2 = Number.parseInt(value, base);
  if (
    // C0 except for HT, LF, FF, CR, space.
    code2 < 9 || code2 === 11 || code2 > 13 && code2 < 32 || // Control character (DEL) of C0, and C1 controls.
    code2 > 126 && code2 < 160 || // Lone high surrogates and low surrogates.
    code2 > 55295 && code2 < 57344 || // Noncharacters.
    code2 > 64975 && code2 < 65008 || /* eslint-disable no-bitwise */
    (code2 & 65535) === 65535 || (code2 & 65535) === 65534 || /* eslint-enable no-bitwise */
    // Out of range
    code2 > 1114111
  ) {
    return "\uFFFD";
  }
  return String.fromCodePoint(code2);
}

// node_modules/micromark-util-decode-string/index.js
var characterEscapeOrReference = /\\([!-/:-@[-`{-~])|&(#(?:\d{1,7}|x[\da-f]{1,6})|[\da-z]{1,31});/gi;
function decodeString(value) {
  return value.replace(characterEscapeOrReference, decode);
}
function decode($0, $1, $2) {
  if ($1) {
    return $1;
  }
  const head = $2.charCodeAt(0);
  if (head === 35) {
    const head2 = $2.charCodeAt(1);
    const hex = head2 === 120 || head2 === 88;
    return decodeNumericCharacterReference($2.slice(hex ? 2 : 1), hex ? 16 : 10);
  }
  return decodeNamedCharacterReference($2) || $0;
}

// node_modules/mdast-util-to-markdown/lib/util/association.js
function association(node2) {
  if (node2.label || !node2.identifier) {
    return node2.label || "";
  }
  return decodeString(node2.identifier);
}

// node_modules/mdast-util-to-markdown/lib/util/compile-pattern.js
function compilePattern(pattern) {
  if (!pattern._compiled) {
    const before = (pattern.atBreak ? "[\\r\\n][\\t ]*" : "") + (pattern.before ? "(?:" + pattern.before + ")" : "");
    pattern._compiled = new RegExp(
      (before ? "(" + before + ")" : "") + (/[|\\{}()[\]^$+*?.-]/.test(pattern.character) ? "\\" : "") + pattern.character + (pattern.after ? "(?:" + pattern.after + ")" : ""),
      "g"
    );
  }
  return pattern._compiled;
}

// node_modules/mdast-util-to-markdown/lib/util/container-phrasing.js
function containerPhrasing(parent, state, info) {
  const indexStack = state.indexStack;
  const children = parent.children || [];
  const results = [];
  let index = -1;
  let before = info.before;
  let encodeAfter;
  indexStack.push(-1);
  let tracker = state.createTracker(info);
  while (++index < children.length) {
    const child = children[index];
    let after;
    indexStack[indexStack.length - 1] = index;
    if (index + 1 < children.length) {
      let handle2 = state.handle.handlers[children[index + 1].type];
      if (handle2 && handle2.peek) handle2 = handle2.peek;
      after = handle2 ? handle2(children[index + 1], parent, state, {
        before: "",
        after: "",
        ...tracker.current()
      }).charAt(0) : "";
    } else {
      after = info.after;
    }
    if (results.length > 0 && (before === "\r" || before === "\n") && child.type === "html") {
      results[results.length - 1] = results[results.length - 1].replace(
        /(\r?\n|\r)$/,
        " "
      );
      before = " ";
      tracker = state.createTracker(info);
      tracker.move(results.join(""));
    }
    let value = state.handle(child, parent, state, {
      ...tracker.current(),
      after,
      before
    });
    if (encodeAfter && encodeAfter === value.slice(0, 1)) {
      value = encodeCharacterReference(encodeAfter.charCodeAt(0)) + value.slice(1);
    }
    const encodingInfo = state.attentionEncodeSurroundingInfo;
    state.attentionEncodeSurroundingInfo = void 0;
    encodeAfter = void 0;
    if (encodingInfo) {
      if (results.length > 0 && encodingInfo.before && before === results[results.length - 1].slice(-1)) {
        results[results.length - 1] = results[results.length - 1].slice(0, -1) + encodeCharacterReference(before.charCodeAt(0));
      }
      if (encodingInfo.after) encodeAfter = after;
    }
    tracker.move(value);
    results.push(value);
    before = value.slice(-1);
  }
  indexStack.pop();
  return results.join("");
}

// node_modules/mdast-util-to-markdown/lib/util/container-flow.js
function containerFlow(parent, state, info) {
  const indexStack = state.indexStack;
  const children = parent.children || [];
  const tracker = state.createTracker(info);
  const results = [];
  let index = -1;
  indexStack.push(-1);
  while (++index < children.length) {
    const child = children[index];
    indexStack[indexStack.length - 1] = index;
    results.push(
      tracker.move(
        state.handle(child, parent, state, {
          before: "\n",
          after: "\n",
          ...tracker.current()
        })
      )
    );
    if (child.type !== "list") {
      state.bulletLastUsed = void 0;
    }
    if (index < children.length - 1) {
      results.push(
        tracker.move(between(child, children[index + 1], parent, state))
      );
    }
  }
  indexStack.pop();
  return results.join("");
}
function between(left, right, parent, state) {
  let index = state.join.length;
  while (index--) {
    const result = state.join[index](left, right, parent, state);
    if (result === true || result === 1) {
      break;
    }
    if (typeof result === "number") {
      return "\n".repeat(1 + result);
    }
    if (result === false) {
      return "\n\n<!---->\n\n";
    }
  }
  return "\n\n";
}

// node_modules/mdast-util-to-markdown/lib/util/indent-lines.js
var eol = /\r?\n|\r/g;
function indentLines(value, map4) {
  const result = [];
  let start = 0;
  let line = 0;
  let match;
  while (match = eol.exec(value)) {
    one2(value.slice(start, match.index));
    result.push(match[0]);
    start = match.index + match[0].length;
    line++;
  }
  one2(value.slice(start));
  return result.join("");
  function one2(value2) {
    result.push(map4(value2, line, !value2));
  }
}

// node_modules/mdast-util-to-markdown/lib/util/safe.js
function safe(state, input, config) {
  const value = (config.before || "") + (input || "") + (config.after || "");
  const positions = [];
  const result = [];
  const infos = {};
  let index = -1;
  while (++index < state.unsafe.length) {
    const pattern = state.unsafe[index];
    if (!patternInScope(state.stack, pattern)) {
      continue;
    }
    const expression = state.compilePattern(pattern);
    let match;
    while (match = expression.exec(value)) {
      const before = "before" in pattern || Boolean(pattern.atBreak);
      const after = "after" in pattern;
      const position = match.index + (before ? match[1].length : 0);
      if (positions.includes(position)) {
        if (infos[position].before && !before) {
          infos[position].before = false;
        }
        if (infos[position].after && !after) {
          infos[position].after = false;
        }
      } else {
        positions.push(position);
        infos[position] = { before, after };
      }
    }
  }
  positions.sort(numerical);
  let start = config.before ? config.before.length : 0;
  const end = value.length - (config.after ? config.after.length : 0);
  index = -1;
  while (++index < positions.length) {
    const position = positions[index];
    if (position < start || position >= end) {
      continue;
    }
    if (position + 1 < end && positions[index + 1] === position + 1 && infos[position].after && !infos[position + 1].before && !infos[position + 1].after || positions[index - 1] === position - 1 && infos[position].before && !infos[position - 1].before && !infos[position - 1].after) {
      continue;
    }
    if (start !== position) {
      result.push(escapeBackslashes(value.slice(start, position), "\\"));
    }
    start = position;
    if (/[!-/:-@[-`{-~]/.test(value.charAt(position)) && (!config.encode || !config.encode.includes(value.charAt(position)))) {
      result.push("\\");
    } else {
      result.push(encodeCharacterReference(value.charCodeAt(position)));
      start++;
    }
  }
  result.push(escapeBackslashes(value.slice(start, end), config.after));
  return result.join("");
}
function numerical(a, b) {
  return a - b;
}
function escapeBackslashes(value, after) {
  const expression = /\\(?=[!-/:-@[-`{-~])/g;
  const positions = [];
  const results = [];
  const whole = value + after;
  let index = -1;
  let start = 0;
  let match;
  while (match = expression.exec(whole)) {
    positions.push(match.index);
  }
  while (++index < positions.length) {
    if (start !== positions[index]) {
      results.push(value.slice(start, positions[index]));
    }
    results.push("\\");
    start = positions[index];
  }
  results.push(value.slice(start));
  return results.join("");
}

// node_modules/mdast-util-to-markdown/lib/util/track.js
function track(config) {
  const options = config || {};
  const now = options.now || {};
  let lineShift = options.lineShift || 0;
  let line = now.line || 1;
  let column = now.column || 1;
  return { move, current, shift };
  function current() {
    return { now: { line, column }, lineShift };
  }
  function shift(value) {
    lineShift += value;
  }
  function move(input) {
    const value = input || "";
    const chunks = value.split(/\r?\n|\r/g);
    const tail = chunks[chunks.length - 1];
    line += chunks.length - 1;
    column = chunks.length === 1 ? column + tail.length : 1 + tail.length + lineShift;
    return value;
  }
}

// node_modules/mdast-util-to-markdown/lib/index.js
function toMarkdown(tree, options) {
  const settings = options || {};
  const state = {
    associationId: association,
    containerPhrasing: containerPhrasingBound,
    containerFlow: containerFlowBound,
    createTracker: track,
    compilePattern,
    enter,
    // @ts-expect-error: GFM / frontmatter are typed in `mdast` but not defined
    // here.
    handlers: { ...handle },
    // @ts-expect-error: add `handle` in a second.
    handle: void 0,
    indentLines,
    indexStack: [],
    join: [...join],
    options: {},
    safe: safeBound,
    stack: [],
    unsafe: [...unsafe]
  };
  configure(state, settings);
  if (state.options.tightDefinitions) {
    state.join.push(joinDefinition);
  }
  state.handle = zwitch("type", {
    invalid,
    unknown,
    handlers: state.handlers
  });
  let result = state.handle(tree, void 0, state, {
    before: "\n",
    after: "\n",
    now: { line: 1, column: 1 },
    lineShift: 0
  });
  if (result && result.charCodeAt(result.length - 1) !== 10 && result.charCodeAt(result.length - 1) !== 13) {
    result += "\n";
  }
  return result;
  function enter(name) {
    state.stack.push(name);
    return exit;
    function exit() {
      state.stack.pop();
    }
  }
}
function invalid(value) {
  throw new Error("Cannot handle value `" + value + "`, expected node");
}
function unknown(value) {
  const node2 = (
    /** @type {Nodes} */
    value
  );
  throw new Error("Cannot handle unknown node `" + node2.type + "`");
}
function joinDefinition(left, right) {
  if (left.type === "definition" && left.type === right.type) {
    return 0;
  }
}
function containerPhrasingBound(parent, info) {
  return containerPhrasing(parent, this, info);
}
function containerFlowBound(parent, info) {
  return containerFlow(parent, this, info);
}
function safeBound(value, config) {
  return safe(this, value, config);
}

// node_modules/mdast-util-gfm-strikethrough/lib/index.js
var constructsWithoutStrikethrough = [
  "autolink",
  "destinationLiteral",
  "destinationRaw",
  "reference",
  "titleQuote",
  "titleApostrophe"
];
handleDelete.peek = peekDelete;
function gfmStrikethroughToMarkdown() {
  return {
    unsafe: [
      {
        character: "~",
        inConstruct: "phrasing",
        notInConstruct: constructsWithoutStrikethrough
      }
    ],
    handlers: { delete: handleDelete }
  };
}
function handleDelete(node2, _, state, info) {
  const tracker = state.createTracker(info);
  const exit = state.enter("strikethrough");
  let value = tracker.move("~~");
  value += state.containerPhrasing(node2, {
    ...tracker.current(),
    before: value,
    after: "~"
  });
  value += tracker.move("~~");
  exit();
  return value;
}
function peekDelete() {
  return "~";
}

// node_modules/mdast-util-gfm-task-list-item/lib/index.js
function gfmTaskListItemToMarkdown() {
  return {
    unsafe: [{ atBreak: true, character: "-", after: "[:|-]" }],
    handlers: { listItem: listItemWithTaskListItem }
  };
}
function listItemWithTaskListItem(node2, parent, state, info) {
  const head = node2.children[0];
  const checkable = typeof node2.checked === "boolean" && head && head.type === "paragraph";
  const checkbox = "[" + (node2.checked ? "x" : " ") + "] ";
  const tracker = state.createTracker(info);
  if (checkable) {
    tracker.move(checkbox);
  }
  let value = handle.listItem(node2, parent, state, {
    ...info,
    ...tracker.current()
  });
  if (checkable) {
    value = value.replace(/^(?:[*+-]|\d+\.)([\r\n]| {1,3})/, check);
  }
  return value;
  function check($0) {
    return $0 + checkbox;
  }
}

// portable-markdown.mjs
var import_markdown = __toESM(require_markdown(), 1);
function text3(value) {
  return { type: "text", value };
}
function portableMarkdown(bytes) {
  const doc = decodeDocument(bytes);
  const omissions = /* @__PURE__ */ new Set();
  function inline(run) {
    const marks = run.marks || {};
    for (const feature of ["font", "highlight", "underline"]) {
      if (marks[feature]) omissions.add(feature);
    }
    let nodes = [];
    for (const [index, line] of run.text.split(/\r\n|\r|\n/u).entries()) {
      if (index) nodes.push({ type: "break" });
      if (line) nodes.push(marks.code ? { type: "inlineCode", value: line } : text3(line));
    }
    if (!nodes.length) return [];
    for (const [mark, type3] of [["bold", "strong"], ["italic", "emphasis"], ["strike", "delete"]]) {
      if (marks[mark]) nodes = [{ type: type3, children: nodes }];
    }
    if (marks.link) {
      const url = import_markdown.default.safeMarkdownHref(marks.link);
      if (url) nodes = [{ type: "link", url, children: nodes }];
      else omissions.add("inactive-link");
    }
    return nodes;
  }
  function block(node2) {
    switch (node2.type) {
      case "paragraph":
      case "heading": {
        const children = node2.runs.flatMap(inline);
        if (!children.length) omissions.add("empty-block");
        return node2.type === "heading" ? { type: "heading", depth: node2.level, children } : { type: "paragraph", children };
      }
      case "quote":
        return { type: "blockquote", children: node2.blocks.map(block) };
      case "codeBlock":
        return { type: "code", lang: node2.language, value: node2.text };
      case "attachment":
        omissions.add("attachment-file");
        return { type: "paragraph", children: [text3(node2.label || "Attachment")] };
      case "list":
        return {
          type: "list",
          ordered: node2.kind === "ordered",
          start: node2.start,
          spread: false,
          children: node2.items.map((item) => ({
            type: "listItem",
            checked: item.checked,
            spread: false,
            children: item.blocks.map(block)
          }))
        };
      default:
        throw new TypeError("Unsupported block");
    }
  }
  const markdown = toMarkdown({ type: "root", children: doc.blocks.map(block) }, {
    bullet: "-",
    fences: true,
    extensions: [gfmStrikethroughToMarkdown(), gfmTaskListItemToMarkdown()]
  });
  return { markdown, omissions: [...omissions].sort() };
}

// merge.mjs
function changedSpan(before, after, segmenter) {
  const limit = Math.min(before.length, after.length);
  let start = 0, suffix = 0;
  while (start < limit && before.charCodeAt(start) === after.charCodeAt(start)) start++;
  while (suffix < limit && before.charCodeAt(before.length - 1 - suffix) === after.charCodeAt(after.length - 1 - suffix)) suffix++;
  if (start + suffix > limit) {
    const latest = start;
    start = limit - suffix;
    suffix = limit - latest;
  }
  const boundaries = [before, after].map((text4) => ({ length: text4.length, segments: segmenter.segment(text4) }));
  for (; ; ) {
    const aligned = Math.min(...boundaries.map((part) => part.segments.containing(start)?.index ?? start));
    if (aligned === start) break;
    start = aligned;
  }
  for (; ; ) {
    const aligned = Math.min(...boundaries.map((part) => {
      const preceding = part.segments.containing(part.length - suffix - 1);
      return preceding ? part.length - preceding.index - preceding.segment.length : suffix;
    }));
    if (aligned === suffix) break;
    suffix = aligned;
  }
  return { start, end: before.length - suffix, replacement: after.slice(start, after.length - suffix) };
}
function mergeInlineText(base, local, remote, orderInsertions, overlapWinner) {
  if (!Intl.Segmenter) return null;
  const uniform = (block) => {
    if (!block.runs?.length) return null;
    const run = { ...block.runs[0], text: "" };
    const style = JSON.stringify(run);
    if (block.runs.some((part) => JSON.stringify({ ...part, text: "" }) !== style)) return null;
    return { text: block.runs.map((part) => part.text).join(""), shell: JSON.stringify({ ...block, runs: [run] }) };
  };
  const [original, ours, theirs] = [base, local, remote].map(uniform);
  if (!original || !ours || !theirs || original.shell !== ours.shell || original.shell !== theirs.shell) return null;
  const segmenter = new Intl.Segmenter("und", { granularity: "grapheme" });
  const before = original.text;
  const left = changedSpan(before, ours.text, segmenter);
  const right = changedSpan(before, theirs.text, segmenter);
  if (orderInsertions && left.start === left.end && right.start === right.end && left.start === right.start) {
    const text5 = before.slice(0, left.start) + right.replacement + left.replacement + before.slice(left.end);
    return { ...base, runs: [{ ...base.runs[0], text: text5 }] };
  }
  if (overlapWinner && Math.max(left.start, right.start) < Math.min(left.end, right.end)) {
    if (left.start === right.start && left.end === right.end) return overlapWinner === "local" ? local : remote;
    const words = new Intl.Segmenter("und", { granularity: "word" }).segment(before);
    const word = words.containing(Math.min(left.start, right.start));
    if (word?.isWordLike && Math.max(left.end, right.end) <= word.index + word.segment.length) {
      return overlapWinner === "local" ? local : remote;
    }
  }
  const [first, second] = left.start <= right.start ? [left, right] : [right, left];
  if (first.end >= second.start) return null;
  const text4 = before.slice(0, first.start) + first.replacement + before.slice(first.end, second.start) + second.replacement + before.slice(second.end);
  return { ...base, runs: [{ ...base.runs[0], text: text4 }] };
}
function mergeDisjointRichEdits(baseBytes, localBytes, remoteBytes, mergeText, { orderInsertions = false, overlapWinner, independentTitle = false } = {}) {
  function mergeSiblings(base2, local2, remote2) {
    const lines = (array) => array.map((node2) => JSON.stringify(node2));
    const before = lines(base2), left = lines(local2), right = lines(remote2);
    const source = before.join("\n"), ours = left.join("\n"), theirs = right.join("\n");
    if (ours === theirs || source === theirs) return local2;
    if (source === ours) return remote2;
    if (before.length !== left.length || before.length !== right.length) {
      let reordered = function(side) {
        let previous = -1;
        for (const line of side) {
          if (!indexes.has(line)) continue;
          const index = indexes.get(line);
          if (index <= previous) return true;
          previous = index;
        }
        return false;
      };
      if ([before, left, right].some((rows) => new Set(rows).size !== rows.length)) return null;
      const indexes = new Map(before.map((line, index) => [line, index]));
      if (reordered(left) || reordered(right)) return null;
      const diff = mergeText(source, ours, theirs);
      return diff.conflict || !diff.merged ? null : diff.merged.split("\n").map((line) => JSON.parse(line));
    }
    const originals = new Set(before);
    const shifted = (side) => side.some((line, index) => line !== before[index] && originals.has(line));
    if (shifted(left) || shifted(right)) return null;
    const output = [];
    for (let i = 0; i < before.length; i++) {
      if (left[i] === right[i] || right[i] === before[i]) output.push(local2[i]);
      else if (left[i] === before[i]) output.push(remote2[i]);
      else {
        const node2 = base2[i];
        if (node2.runs) {
          const paragraph2 = mergeInlineText(node2, local2[i], remote2[i], orderInsertions, overlapWinner);
          if (!paragraph2) return null;
          output.push(paragraph2);
          continue;
        }
        const children = Array.isArray(node2.items) ? "items" : "blocks";
        if (![node2, local2[i], remote2[i]].every((value) => Array.isArray(value[children]))) return null;
        const shell = (value) => JSON.stringify(Object.fromEntries(Object.entries(value).filter(([key2]) => key2 !== children)));
        let result = node2;
        if ([node2, local2[i], remote2[i]].every((item) => typeof item.checked === "boolean" && Array.isArray(item.blocks))) {
          result = { ...node2, checked: local2[i].checked === node2.checked ? remote2[i].checked : local2[i].checked };
        } else if (shell(node2) !== shell(local2[i]) || shell(node2) !== shell(remote2[i])) return null;
        const merged = mergeSiblings(node2[children], local2[i][children], remote2[i][children]);
        if (!merged) return null;
        output.push({ ...result, [children]: merged });
      }
    }
    return output;
  }
  const base = decodeDocument(baseBytes), local = decodeDocument(localBytes), remote = decodeDocument(remoteBytes);
  const documents = [base, local, remote];
  const hasTitle = ({ blocks: [first] }) => first.type === "heading" && first.level === 1;
  if (independentTitle && documents.some(hasTitle)) {
    const titles = documents.map((doc) => hasTitle(doc) ? doc.blocks[0] : null);
    const [before, ours, theirs] = titles.map((title2) => title2?.runs.length ? JSON.stringify(title2) : null);
    let title;
    if (ours === theirs || theirs === before) title = titles[1];
    else if (ours === before) title = titles[2];
    else if (overlapWinner) title = overlapWinner === "local" ? titles[1] : titles[2];
    else return null;
    const isPlaceholder = (block) => block.type === "paragraph" && !block.runs.length;
    const placeholder = isPlaceholder(base.blocks[0]);
    const bodies = documents.map((doc, i) => titles[i] || placeholder && isPlaceholder(doc.blocks[0]) ? doc.blocks.slice(1) : doc.blocks);
    const body = mergeSiblings(...bodies);
    if (!body) return null;
    const heading2 = title ?? { type: "heading", level: 1, runs: [] };
    return encodeDocument({ ...base, blocks: [heading2, ...body] });
  }
  const blocks = mergeSiblings(base.blocks, local.blocks, remote.blocks);
  return blocks && encodeDocument({ ...base, blocks });
}
export {
  cloudKitDocuments,
  createCloudKitAuthTransport,
  decodeDocument,
  encodeDocument,
  matchingGeneratedTitle,
  mergeDisjointRichEdits,
  portableMarkdown,
  renderBody
};
