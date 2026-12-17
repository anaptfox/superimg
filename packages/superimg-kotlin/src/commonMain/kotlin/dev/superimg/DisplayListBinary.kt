package dev.superimg

/**
 * Random-access byte source for zero-copy SIDL decoding (e.g., JNI `DirectByteBuffer` or `ByteArray`).
 */
public interface SidlByteSource {
    public val size: Int
    public fun byteAt(index: Int): Byte
    public fun copyRange(start: Int, length: Int): ByteArray
}

private class ByteArraySidlSource(
    private val bytes: ByteArray,
    override val size: Int = bytes.size,
) : SidlByteSource {
    override fun byteAt(index: Int): Byte = bytes[index]
    override fun copyRange(start: Int, length: Int): ByteArray = bytes.copyOfRange(start, start + length)
}

/**
 * Compact zero-dependency decoder for `SIDL` v1 binary DisplayList frames.
 * Matches `display-list-binary.ts` and `DisplayListBinary.swift` byte-for-byte.
 */
public object DisplayListBinaryDecoder {
    private val MAGIC = byteArrayOf(0x53, 0x49, 0x44, 0x4C) // "SIDL"
    private val BLEND_MODES = arrayOf(
        DisplayBlendMode.NORMAL,
        DisplayBlendMode.MULTIPLY,
        DisplayBlendMode.SCREEN,
        DisplayBlendMode.OVERLAY,
    )
    private val LINE_CAPS = arrayOf(DisplayLineCap.BUTT, DisplayLineCap.ROUND, DisplayLineCap.SQUARE)
    private val LINE_JOINS = arrayOf(DisplayLineJoin.MITER, DisplayLineJoin.ROUND, DisplayLineJoin.BEVEL)
    private val IMAGE_FITS = arrayOf(DisplayImageFit.COVER, DisplayImageFit.CONTAIN, DisplayImageFit.FILL)
    private val TEXT_ALIGNS = arrayOf(DisplayTextAlign.LEFT, DisplayTextAlign.CENTER, DisplayTextAlign.RIGHT)

    public fun decode(bytes: ByteArray): DisplayListFrame = decode(ByteArraySidlSource(bytes))

    public fun decode(source: SidlByteSource): DisplayListFrame {
        val r = Reader(source)
        for (expected in MAGIC) {
            if (r.u8().toByte() != expected) {
                throw DisplayListValidationException("Invalid DisplayList binary magic header (expected SIDL)")
            }
        }
        val version = r.u16()
        if (version != 1) {
            throw DisplayListValidationException("Unsupported DisplayList binary version: $version")
        }
        r.u16() // reserved flags
        val width = r.f64()
        val height = r.f64()

        val stringCount = r.varint()
        val strings = ArrayList<String>(stringCount)
        repeat(stringCount) {
            val len = r.varint()
            strings.add(r.slice(len).decodeToString())
        }

        val opCount = r.varint()
        val ops = ArrayList<DisplayOp>(opCount)
        repeat(opCount) {
            val kindCode = r.u8()
            val baseFlags = r.u16()
            val id = readString(r, strings)
            val bounds = DisplayBounds(r.f64(), r.f64(), r.f64(), r.f64())
            val matrix = if ((baseFlags and (1 shl 0)) != 0) {
                DisplayMatrix(r.f64(), r.f64(), r.f64(), r.f64(), r.f64(), r.f64())
            } else {
                null
            }
            val opacity = if ((baseFlags and (1 shl 1)) != 0) r.f64() else 1.0
            val blendMode = if ((baseFlags and (1 shl 2)) != 0) {
                val idx = r.u8()
                if (idx in BLEND_MODES.indices) BLEND_MODES[idx] else DisplayBlendMode.NORMAL
            } else {
                null
            }
            val clips = if ((baseFlags and (1 shl 3)) != 0) {
                val count = r.varint()
                List(count) {
                    val cx = r.f64()
                    val cy = r.f64()
                    val cw = r.f64()
                    val ch = r.f64()
                    val hasRadius = r.u8() != 0
                    val rad = if (hasRadius) r.f64() else null
                    DisplayClip(cx, cy, cw, ch, rad)
                }
            } else {
                null
            }
            val entity = if ((baseFlags and (1 shl 4)) != 0) readString(r, strings) else null
            val sourceRef = if ((baseFlags and (1 shl 5)) != 0) readString(r, strings) else null
            val origin = if ((baseFlags and (1 shl 6)) != 0) {
                val oFlags = r.u8()
                val file = readString(r, strings)
                val line = if ((oFlags and (1 shl 0)) != 0) r.i32() else null
                val column = if ((oFlags and (1 shl 1)) != 0) r.i32() else null
                val path = if ((oFlags and (1 shl 2)) != 0) readString(r, strings) else null
                val blockId = if ((oFlags and (1 shl 3)) != 0) readString(r, strings) else null
                DisplayOriginRef(file, line, column, path, blockId)
            } else {
                null
            }
            val feather = if ((baseFlags and (1 shl 7)) != 0) r.f64() else null

            val mask = if (baseFlags and 256 != 0) {
                val flags = r.u8()
                val rule = when {
                    flags and 2 == 0 -> null
                    flags and 4 != 0 -> DisplayFillRule.EVENODD
                    else -> DisplayFillRule.NONZERO
                }
                DisplayMask(if (flags and 1 != 0) "alpha" else "path", readString(r, strings), rule)
            } else null
            val shadow = if (baseFlags and 512 != 0) {
                val inset = r.u8() != 0
                DisplayShadow(readString(r, strings), r.f64(), r.f64(), r.f64(), inset)
            } else null

            when (kindCode) {
                0 -> {
                    val f = r.u8()
                    val fill = if ((f and (1 shl 0)) != 0) readPaint(r, strings) else null
                    val stroke = if ((f and (1 shl 1)) != 0) readStroke(r, strings) else null
                    val radius = if ((f and (1 shl 2)) != 0) r.f64() else null
                    ops.add(
                        DisplayOp.Rect(
                            id = id, bounds = bounds, matrix = matrix, opacity = opacity,
                            blendMode = blendMode, clips = clips, entity = entity, sourceRef = sourceRef,
                            origin = origin, feather = feather, mask = mask, shadow = shadow,
                            fill = fill, stroke = stroke, radius = radius,
                            borderBox = if (f and 8 != 0) true else null,
                        ),
                    )
                }
                1 -> {
                    val f = r.u8()
                    val fill = if ((f and (1 shl 0)) != 0) readPaint(r, strings) else null
                    val stroke = if ((f and (1 shl 1)) != 0) readStroke(r, strings) else null
                    ops.add(
                        DisplayOp.Ellipse(
                            id = id, bounds = bounds, matrix = matrix, opacity = opacity,
                            blendMode = blendMode, clips = clips, entity = entity, sourceRef = sourceRef,
                            origin = origin, feather = feather, mask = mask, shadow = shadow,
                            fill = fill, stroke = stroke,
                        ),
                    )
                }
                2 -> {
                    val f = r.u8()
                    val d = readString(r, strings)
                    val fill = if ((f and (1 shl 0)) != 0) readPaint(r, strings) else null
                    val fillRule = if ((f and (1 shl 1)) != 0) {
                        if ((f and (1 shl 2)) != 0) DisplayFillRule.EVENODD else DisplayFillRule.NONZERO
                    } else {
                        null
                    }
                    val stroke = if ((f and (1 shl 3)) != 0) readStroke(r, strings) else null
                    val trimStart = if ((f and (1 shl 4)) != 0) r.f64() else null
                    val trimEnd = if ((f and (1 shl 5)) != 0) r.f64() else null
                    val trimOffset = if ((f and (1 shl 6)) != 0) r.f64() else null
                    ops.add(
                        DisplayOp.Path(
                            id = id, bounds = bounds, matrix = matrix, opacity = opacity,
                            blendMode = blendMode, clips = clips, entity = entity, sourceRef = sourceRef,
                            origin = origin, feather = feather, mask = mask, shadow = shadow,
                            d = d, fill = fill, fillRule = fillRule,
                            stroke = stroke, trimStart = trimStart, trimEnd = trimEnd, trimOffset = trimOffset,
                        ),
                    )
                }
                3 -> {
                    val f = r.u8()
                    val fitIdx = f and 0x03
                    val fit = if (fitIdx in IMAGE_FITS.indices) IMAGE_FITS[fitIdx] else DisplayImageFit.COVER
                    val pixelArt = if ((f and (1 shl 2)) != 0) (f and (1 shl 3)) != 0 else null
                    val asset = readString(r, strings)
                    val radius = if ((f and (1 shl 4)) != 0) r.f64() else null
                    ops.add(
                        DisplayOp.Image(
                            id = id, bounds = bounds, matrix = matrix, opacity = opacity,
                            blendMode = blendMode, clips = clips, entity = entity, sourceRef = sourceRef,
                            origin = origin, feather = feather, mask = mask, shadow = shadow,
                            asset = asset, fit = fit,
                            pixelArt = pixelArt, radius = radius,
                        ),
                    )
                }
                4 -> {
                    val f = r.u8()
                    val fontStyle = if ((f and 1) != 0) DisplayFontStyle.ITALIC else DisplayFontStyle.NORMAL
                    val alignIdx = (f ushr 1) and 0x03
                    val align = if (alignIdx in TEXT_ALIGNS.indices) TEXT_ALIGNS[alignIdx] else DisplayTextAlign.LEFT
                    val metricsExact = (f and (1 shl 3)) != 0
                    val hasLetterSpacing = (f and (1 shl 4)) != 0
                    val fontFamily = readString(r, strings)
                    val fontSize = r.f64()
                    val fontWeight = r.i32()
                    val letterSpacing = if (hasLetterSpacing) r.f64() else null
                    val lineHeight = r.f64()
                    val color = readString(r, strings)
                    val lineCount = r.varint()
                    val lines = List(lineCount) {
                        DisplayTextLine(
                            text = readString(r, strings),
                            x = r.f64(),
                            y = r.f64(),
                            baselineY = r.f64(),
                            width = r.f64(),
                            runs = if (f and 32 != 0) List(r.varint()) {
                                val flags = r.u8()
                                DisplayTextRun(
                                    text = readString(r, strings),
                                    x = r.f64(),
                                    width = r.f64(),
                                    color = if (flags and 1 != 0) readString(r, strings) else null,
                                    fontWeight = if (flags and 2 != 0) r.i32() else null,
                                    fontStyle = when {
                                        flags and 4 == 0 -> null
                                        flags and 8 != 0 -> DisplayFontStyle.ITALIC
                                        else -> DisplayFontStyle.NORMAL
                                    },
                                    fontSize = if (flags and 16 != 0) r.f64() else null,
                                )
                            }.ifEmpty { null } else null,
                        )
                    }
                    ops.add(
                        DisplayOp.Text(
                            id = id, bounds = bounds, matrix = matrix, opacity = opacity,
                            blendMode = blendMode, clips = clips, entity = entity, sourceRef = sourceRef,
                            origin = origin, feather = feather, mask = mask, shadow = shadow,
                            lines = lines, fontFamily = fontFamily,
                            fontSize = fontSize, fontWeight = fontWeight, fontStyle = fontStyle,
                            letterSpacing = letterSpacing, lineHeight = lineHeight, align = align,
                            color = color, metricsExact = metricsExact,
                        ),
                    )
                }
                5 -> {
                    val flags = r.u8()
                    ops.add(
                        DisplayOp.Video(
                            id = id, bounds = bounds, matrix = matrix, opacity = opacity,
                            blendMode = blendMode, clips = clips, entity = entity, sourceRef = sourceRef,
                            origin = origin, feather = feather, mask = mask, shadow = shadow,
                            fit = IMAGE_FITS.getOrNull(flags and 3) ?: DisplayImageFit.COVER,
                            asset = readString(r, strings),
                            radius = if (flags and 4 != 0) r.f64() else null,
                            atSeconds = if (flags and 8 != 0) r.f64() else null,
                        ),
                    )
                }
                else -> throw DisplayListValidationException("Unknown DisplayOp binary kind code: $kindCode")
            }
        }

        val anchorCount = r.varint()
        val anchors = List(anchorCount) {
            DisplayAnchor(
                entity = readString(r, strings),
                name = readString(r, strings),
                x = r.f64(),
                y = r.f64(),
            )
        }

        val issueCount = r.varint()
        val issues = List(issueCount) {
            val hasNodeId = r.u8() != 0
            val nodeId = if (hasNodeId) readString(r, strings) else null
            val code = readString(r, strings)
            val message = readString(r, strings)
            DisplayIssue(nodeId = nodeId, code = code, message = message)
        }

        return DisplayListFrame(
            kind = DISPLAY_LIST_KIND,
            schemaVersion = DISPLAY_LIST_SCHEMA_VERSION,
            width = width,
            height = height,
            ops = ops,
            anchors = anchors,
            issues = issues,
        ).also { it.validate() }
    }

    private fun readString(r: Reader, strings: List<String>): String {
        val idx = r.varint()
        if (idx < 0 || idx >= strings.size) {
            throw DisplayListValidationException("DisplayList binary string index out of bounds: $idx")
        }
        return strings[idx]
    }

    private fun readPaint(r: Reader, strings: List<String>): DisplayPaint = when (val tag = r.u8()) {
        1 -> DisplayPaint.Solid(color = readString(r, strings))
        2 -> {
            val x1 = r.f64()
            val y1 = r.f64()
            val x2 = r.f64()
            val y2 = r.f64()
            val count = r.varint()
            val stops = List(count) { GradientStop(readString(r, strings), r.f64()) }
            DisplayPaint.LinearGradient(x1, y1, x2, y2, stops)
        }
        3 -> {
            val cx = r.f64()
            val cy = r.f64()
            val rad = r.f64()
            val count = r.varint()
            val stops = List(count) { GradientStop(readString(r, strings), r.f64()) }
            DisplayPaint.RadialGradient(cx, cy, rad, stops)
        }
        else -> throw DisplayListValidationException("Unknown DisplayPaint binary tag: $tag")
    }

    private fun readStroke(r: Reader, strings: List<String>): DisplayStroke {
        val color = readString(r, strings)
        val width = r.f64()
        val flags = r.u8()
        val capCode = flags and 0x03
        val joinCode = (flags ushr 2) and 0x03
        val lineCap = if (capCode in 1..3) LINE_CAPS[capCode - 1] else null
        val lineJoin = if (joinCode in 1..3) LINE_JOINS[joinCode - 1] else null
        val dashArray = if ((flags and (1 shl 4)) != 0) {
            val len = r.varint()
            List(len) { r.f64() }
        } else {
            null
        }
        val dashOffset = if ((flags and (1 shl 5)) != 0) r.f64() else null
        return DisplayStroke(color, width, lineCap, lineJoin, dashArray, dashOffset)
    }

    private class Reader(private val source: SidlByteSource) {
        private var pos = 0

        fun u8(): Int {
            if (pos >= source.size) throw DisplayListValidationException("Unexpected EOF in SIDL")
            return source.byteAt(pos++).toInt() and 0xFF
        }

        fun u16(): Int {
            val b0 = u8()
            val b1 = u8()
            return b0 or (b1 shl 8)
        }

        fun i32(): Int {
            val b0 = u8()
            val b1 = u8()
            val b2 = u8()
            val b3 = u8()
            return b0 or (b1 shl 8) or (b2 shl 16) or (b3 shl 24)
        }

        fun f64(): Double {
            var bits = 0L
            for (shift in 0 until 64 step 8) {
                bits = bits or (u8().toLong() shl shift)
            }
            return Double.fromBits(bits)
        }

        fun varint(): Int {
            var result = 0
            var shift = 0
            while (true) {
                val b = u8()
                result = result or ((b and 0x7F) shl shift)
                if ((b and 0x80) == 0) return result
                shift += 7
                if (shift > 35) throw DisplayListValidationException("SIDL varint overflow")
            }
        }

        fun slice(len: Int): ByteArray {
            if (len < 0 || pos + len > source.size) {
                throw DisplayListValidationException("Unexpected EOF in SIDL slice")
            }
            val out = source.copyRange(pos, len)
            pos += len
            return out
        }
    }
}
