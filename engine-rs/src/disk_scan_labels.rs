//! Localized category & user-folder labels (`en` / `fr`) for the native disk scanner.

pub type DirSpec = (&'static str, &'static str, &'static str);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DiskLang { En, Fr }

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DiskLabels {
    pub media: &'static str,
    pub docs: &'static str,
    pub apps: &'static str,
    pub caches: &'static str,
    pub downloads: &'static str,
    pub system_macos: &'static str,
    pub system_other: &'static str,
    pub media_specs: &'static [DirSpec],
    pub docs_specs: &'static [DirSpec],
}

const EN_MEDIA_SPECS: &[DirSpec] = &[("Pictures", "Photos", "photos"), ("Movies", "Movies", "media"), ("Music", "Music", "media")];
const FR_MEDIA_SPECS: &[DirSpec] = &[("Pictures", "Photos", "photos"), ("Movies", "Vidéos", "media"), ("Music", "Musique", "media")];
const EN_DOCS_SPECS: &[DirSpec] = &[("Desktop", "Desktop", "docs"), ("Documents", "Documents", "docs")];
const FR_DOCS_SPECS: &[DirSpec] = &[("Desktop", "Bureau", "docs"), ("Documents", "Documents", "docs")];

pub const LABELS_EN: DiskLabels = DiskLabels {
    media: "Media",
    docs: "Desktop & Docs",
    apps: "Applications",
    caches: "Dev Caches",
    downloads: "Downloads",
    system_macos: "System & Library",
    system_other: "System & Files",
    media_specs: EN_MEDIA_SPECS,
    docs_specs: EN_DOCS_SPECS,
};

pub const LABELS_FR: DiskLabels = DiskLabels {
    media: "Médias",
    docs: "Bureau & Docs",
    apps: "Applications",
    caches: "Caches Dev",
    downloads: "Téléchargements",
    system_macos: "Système & Biblio.",
    system_other: "Système & Fichiers",
    media_specs: FR_MEDIA_SPECS,
    docs_specs: FR_DOCS_SPECS,
};

impl DiskLang {
    pub fn from_code(code: &str) -> Self {
        let norm = code.trim().to_ascii_lowercase();
        if norm == "fr" || norm.starts_with("fr-") || norm.starts_with("fr_") { Self::Fr } else { Self::En }
    }

    pub fn from_query(query: Option<&str>) -> Self {
        let Some(q) = query else { return Self::En; };
        for pair in q.split('&') {
            if let Some((k, v)) = pair.split_once('=') {
                if k == "lang" { return Self::from_code(v); }
            }
        }
        Self::En
    }

    pub fn labels(self) -> &'static DiskLabels {
        match self { Self::Fr => &LABELS_FR, Self::En => &LABELS_EN }
    }
}

impl DiskLabels {
    pub fn system_label(&self) -> &'static str {
        if cfg!(target_os = "macos") { self.system_macos } else { self.system_other }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_lang_from_query_with_en_default() {
        assert_eq!(DiskLang::from_query(None), DiskLang::En);
        assert_eq!(DiskLang::from_query(Some("")), DiskLang::En);
        assert_eq!(DiskLang::from_query(Some("lang=en")), DiskLang::En);
        assert_eq!(DiskLang::from_query(Some("lang=de")), DiskLang::En);
        assert_eq!(DiskLang::from_query(Some("other=fr")), DiskLang::En);
        assert_eq!(DiskLang::from_query(Some("lang=fr")), DiskLang::Fr);
        assert_eq!(DiskLang::from_query(Some("foo=1&lang=FR&bar=2")), DiskLang::Fr);
        assert_eq!(DiskLang::from_query(Some("lang=fr-FR")), DiskLang::Fr);
    }

    #[test]
    fn exposes_complete_fr_and_en_label_sets() {
        let (fr, en) = (DiskLang::Fr.labels(), DiskLang::En.labels());
        assert_eq!((fr.media, fr.docs, fr.apps, fr.caches, fr.downloads), ("Médias", "Bureau & Docs", "Applications", "Caches Dev", "Téléchargements"));
        assert_eq!((fr.system_macos, fr.system_other, fr.media_specs[1].1, fr.docs_specs[0].1), ("Système & Biblio.", "Système & Fichiers", "Vidéos", "Bureau"));
        assert_eq!((en.media, en.docs, en.apps, en.caches, en.downloads), ("Media", "Desktop & Docs", "Applications", "Dev Caches", "Downloads"));
        assert_eq!((en.system_macos, en.system_other, en.media_specs[1].1, en.docs_specs[0].1), ("System & Library", "System & Files", "Movies", "Desktop"));
    }
}
