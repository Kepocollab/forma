//! UTC calendar arithmetic shared with `src/plan/planDates.ts` (strict ISO days, no time zones).

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Day {
    pub year: i64,
    pub month: i64,
    pub day: i64,
}

fn is_leap(year: i64) -> bool {
    (year % 4 == 0 && year % 100 != 0) || year % 400 == 0
}

fn days_in_month(year: i64, month: i64) -> i64 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if is_leap(year) => 29,
        2 => 28,
        _ => 0,
    }
}

/// Strict YYYY-MM-DD; rejects impossible days such as 2027-02-30.
pub fn parse_iso_day(value: &str) -> Option<Day> {
    let text = value.trim();
    let bytes = text.as_bytes();
    if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return None;
    }
    let digits = |range: std::ops::Range<usize>| -> Option<i64> {
        let part = &text[range];
        part.bytes().all(|b| b.is_ascii_digit()).then(|| part.parse().ok()).flatten()
    };
    let (year, month, day) = (digits(0..4)?, digits(5..7)?, digits(8..10)?);
    if !(1..=12).contains(&month) || day < 1 || day > days_in_month(year, month) {
        return None;
    }
    Some(Day { year, month, day })
}

pub fn to_iso(day: Day) -> String {
    format!("{:04}-{:02}-{:02}", day.year, day.month, day.day)
}

/// Days since 1970-01-01 (Howard Hinnant's civil algorithm).
fn days_from_civil(d: Day) -> i64 {
    let y = if d.month <= 2 { d.year - 1 } else { d.year };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let mp = (d.month + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d.day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

pub fn civil_from_days(z: i64) -> Day {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    Day { year: yoe + era * 400 + i64::from(month <= 2), month, day }
}

pub fn add_days(iso: &str, offset: i64) -> String {
    match parse_iso_day(iso) {
        Some(day) => to_iso(civil_from_days(days_from_civil(day) + offset)),
        None => iso.to_string(),
    }
}

/// Day number 1 is the project start.
pub fn iso_for_day(start: &str, day_number: i64) -> String {
    add_days(start, day_number - 1)
}

/// Folded (accent-free, lower-case) FR/EN month words.
pub fn month_from_word(key: &str) -> Option<i64> {
    Some(match key.trim_end_matches('.') {
        "janvier" | "janv" | "january" | "jan" => 1,
        "fevrier" | "fevr" | "february" | "feb" => 2,
        "mars" | "march" | "mar" => 3,
        "avril" | "avr" | "april" | "apr" => 4,
        "mai" | "may" => 5,
        "juin" | "june" | "jun" => 6,
        "juillet" | "juil" | "july" | "jul" => 7,
        "aout" | "august" | "aug" => 8,
        "septembre" | "sept" | "september" | "sep" => 9,
        "octobre" | "oct" | "october" => 10,
        "novembre" | "nov" | "november" => 11,
        "decembre" | "dec" | "december" => 12,
        _ => return None,
    })
}

/// Today's UTC calendar day, like `todayIso()` in the browser.
pub fn today_iso() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs() as i64)
        .unwrap_or(0);
    to_iso(civil_from_days(secs.div_euclid(86_400)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn calendar_arithmetic_matches_the_browser() {
        assert_eq!(add_days("2027-05-01", 24), "2027-05-25");
        assert_eq!(add_days("2028-02-28", 1), "2028-02-29");
        assert_eq!(add_days("2027-12-30", 3), "2028-01-02");
        assert_eq!(add_days("2027-03-27", 2), "2027-03-29");
        assert!(parse_iso_day("2027-02-30").is_none());
        assert_eq!(civil_from_days(0), Day { year: 1970, month: 1, day: 1 });
    }
}
