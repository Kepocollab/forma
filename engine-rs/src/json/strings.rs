//! JSON string literal decoding, including `\u` surrogate pairs.

pub(super) fn parse_string(bytes: &[u8], pos: &mut usize) -> Result<String, String> {
    *pos += 1;
    let mut out = String::new();
    let mut chunk = *pos;
    loop {
        let Some(byte) = bytes.get(*pos).copied() else {
            return Err("unterminated string".to_string());
        };
        match byte {
            b'"' => {
                out.push_str(text(bytes, chunk, *pos)?);
                *pos += 1;
                return Ok(out);
            }
            b'\\' => {
                out.push_str(text(bytes, chunk, *pos)?);
                *pos += 1;
                let escaped = *bytes
                    .get(*pos)
                    .ok_or_else(|| "truncated escape".to_string())?;
                *pos += 1;
                match escaped {
                    b'"' => out.push('"'),
                    b'\\' => out.push('\\'),
                    b'/' => out.push('/'),
                    b'b' => out.push('\u{8}'),
                    b'f' => out.push('\u{c}'),
                    b'n' => out.push('\n'),
                    b'r' => out.push('\r'),
                    b't' => out.push('\t'),
                    b'u' => out.push(unicode_escape(bytes, pos)?),
                    _ => return Err(format!("invalid escape at byte {}", *pos - 1)),
                }
                chunk = *pos;
            }
            _ => *pos += 1,
        }
    }
}

fn unicode_escape(bytes: &[u8], pos: &mut usize) -> Result<char, String> {
    let high = hex4(bytes, pos)?;
    let code = if (0xD800..0xDC00).contains(&high) {
        if bytes.get(*pos) == Some(&b'\\') && bytes.get(*pos + 1) == Some(&b'u') {
            *pos += 2;
            let low = hex4(bytes, pos)?;
            if (0xDC00..0xE000).contains(&low) {
                0x10000 + ((high - 0xD800) << 10) + (low - 0xDC00)
            } else {
                0xFFFD
            }
        } else {
            0xFFFD
        }
    } else {
        high
    };
    Ok(char::from_u32(code).unwrap_or('\u{FFFD}'))
}

fn hex4(bytes: &[u8], pos: &mut usize) -> Result<u32, String> {
    let end = *pos + 4;
    let digits = bytes
        .get(*pos..end)
        .ok_or_else(|| "truncated unicode escape".to_string())?;
    let text = std::str::from_utf8(digits).map_err(|_| "invalid unicode escape".to_string())?;
    let value = u32::from_str_radix(text, 16).map_err(|_| "invalid unicode escape".to_string())?;
    *pos = end;
    Ok(value)
}

fn text<'a>(bytes: &'a [u8], start: usize, end: usize) -> Result<&'a str, String> {
    std::str::from_utf8(&bytes[start..end]).map_err(|_| "invalid utf-8 inside string".to_string())
}
