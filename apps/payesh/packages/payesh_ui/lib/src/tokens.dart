import 'package:flutter/material.dart';

/// Which visual language a native app wears.
///
/// * [classic] — the original Payesh tokens (client/styles.css).
/// * [nabd] — «نبض», the user panel's design system (client/pulse.css): teal primary, layered
///   surfaces with a soft teal glow, radius 18, numbers in the primary colour. The native owner
///   panel uses it (row 147) so it looks like the user panel and like the owner web panel
///   (apps/owner-panel/web/app.css). Light colours that fail AA in pulse.css are darkened here
///   (see a11y_contrast_test.dart): muted #5d7d76 → #4f6f68, text/filled primary #0d9488 →
///   #0f766e (#0d9488 stays as the gradient start only).
/// * [minimal] — row 179, chosen by the owner: «مینیمال حرفه‌ای» (shadcn/ui · Linear · Vercel).
///   Neutral zinc surfaces, hairline borders, flat cards (no glow, no gradients), radius 10, one
///   violet accent; the active navigation item is a soft grey pill with ink text. Light and dark
///   are both first-class (each app has a روشن / تاریک / سیستم switch).
/// * [quicklook] — row 191, «قالب کوییک»: light «داشبورد مدرسه» (soft #EEEFF4 page, white cards,
///   hairlines, radius 22, pill buttons/nav items, the school green #087E55) and dark «داشبورد
///   کوییک» (warm #211713, #2C211B cards, the gold-orange #E0713F filled buttons with dark ink,
///   #F0913F accent). 1:1 with client/quicklook.css (web), same radius, the same status colours.
enum PayeshLook { classic, nabd, minimal, quicklook }

/// Design tokens of the Payesh design system. Colours are the web client's CSS variables
/// (client/styles.css `:root` and its `prefers-color-scheme: dark` block, or client/pulse.css for
/// [PayeshLook.nabd]), so both clients look the same; spacing / radius / type scale / breakpoints
/// are shared by every widget.
@immutable
final class PayeshTokens extends ThemeExtension<PayeshTokens> {
  const PayeshTokens({
    required this.bg,
    required this.card,
    required this.ink,
    required this.muted,
    required this.line,
    required this.primary,
    required this.soft,
    required this.success,
    required this.successBg,
    required this.danger,
    required this.dangerBg,
    required this.warning,
    required this.warningBg,
    required this.info,
    required this.infoBg,
    this.look = PayeshLook.classic,
    Color? primary2,
    Color? glow,
    this.accent = const Color(0xFFF59E0B),
    Color? ink2,
    Color? navBg,
    Color? track,
    Color? onPrimary,
    Color? frame,
  }) : primary2 = primary2 ?? primary,
       frame = frame ?? line,
       glow = glow ?? const Color(0x00000000),
       ink2 = ink2 ?? ink,
       navBg = navBg ?? card,
       track = track ?? line,
       onPrimary = onPrimary ?? const Color(0xFFFFFFFF);

  static const PayeshTokens light = PayeshTokens(
    bg: Color(0xFFF4F6FA),
    card: Color(0xFFFFFFFF),
    ink: Color(0xFF0F172A),
    muted: Color(
      0xFF5F6F86,
    ), // web #64748b is 4.40:1 on --bg; darkened to pass AA
    line: Color(0xFFE2E8F0),
    primary: Color(0xFF1E3A8A),
    soft: Color(0xFFEEF3FF),
    success: Color(0xFF0F766E),
    successBg: Color(0xFFE7F7F3),
    danger: Color(0xFFB42318),
    dangerBg: Color(0xFFFEE4E2),
    warning: Color(0xFFB45309),
    warningBg: Color(0xFFFEF3E2),
    info: Color(0xFF6D28D9),
    infoBg: Color(0xFFF3ECFF),
  );

  /// Dark: web dark surfaces; foreground accents lifted so text keeps ≥ 4.5:1 (see a11y tests).
  static const PayeshTokens dark = PayeshTokens(
    bg: Color(0xFF0B1220),
    card: Color(0xFF121B2E),
    ink: Color(0xFFE5EAF3),
    muted: Color(0xFF9AA8BF),
    line: Color(0xFF22304A),
    primary: Color(0xFF8FB4FF),
    soft: Color(0xFF16223A),
    success: Color(0xFF5EEAD4),
    successBg: Color(0xFF0D2F2A),
    danger: Color(0xFFFDA29B),
    dangerBg: Color(0xFF3A1715),
    warning: Color(0xFFFCC97A),
    warningBg: Color(0xFF3A2A12),
    info: Color(0xFFC4B5FD),
    infoBg: Color(0xFF241A3D),
  );

  /// «نبض» (client/pulse.css) — light. `--primary #0d9488` is the gradient start ([primary2]);
  /// text, links and filled buttons use `--primary-2 #0f766e` so they pass AA on every surface.
  static const PayeshTokens nabdLight = PayeshTokens(
    look: PayeshLook.nabd,
    bg: Color(0xFFEEF7F5),
    card: Color(0xFFFFFFFF),
    ink: Color(0xFF0F2B27),
    muted: Color(
      0xFF4F6F68,
    ), // pulse #5d7d76 is 4.33:1 on --bg; darkened to pass AA
    line: Color(0xFFD7EBE6),
    primary: Color(0xFF0F766E),
    primary2: Color(0xFF0D9488),
    soft: Color(0xFFDCF4EE),
    success: Color(0xFF0F766E),
    successBg: Color(0xFFE2F6F1),
    danger: Color(0xFFB42318),
    dangerBg: Color(0xFFFEE4E2),
    warning: Color(0xFFB45309),
    warningBg: Color(0xFFFEF3E2),
    info: Color(0xFF6D28D9),
    infoBg: Color(0xFFF3ECFF),
    glow: Color(0x1A0D9488), // --shadow rgba(13,148,136,.10)
  );

  /// «نبض» — dark (pulse.css `prefers-color-scheme: dark`); filled buttons get dark ink.
  static const PayeshTokens nabdDark = PayeshTokens(
    look: PayeshLook.nabd,
    bg: Color(0xFF07110F),
    card: Color(0xFF0E1D1A),
    ink: Color(0xFFE6F5F0),
    muted: Color(0xFF91B1A8),
    line: Color(0xFF203B35),
    primary: Color(0xFF14B8A6),
    primary2: Color(0xFF2DD4BF),
    soft: Color(0xFF122724),
    success: Color(0xFF5EEAD4),
    successBg: Color(0xFF0C2B25),
    danger: Color(0xFFFDA29B),
    dangerBg: Color(0xFF3A1715),
    warning: Color(0xFFFCC97A),
    warningBg: Color(0xFF3A2A12),
    info: Color(0xFFC4B5FD),
    infoBg: Color(0xFF241A3D),
    glow: Color(0x47000000), // --shadow rgba(0,0,0,.28)
  );

  /// «مینیمال حرفه‌ای» — light. Row 180: design 2 of design/payesh-ui-proposals.html as drawn
  /// (shadcn/ui zinc): white page, #FAFAFA navigation, near-black filled primary, violet only for
  /// links / accents, outlined status pills. client/pulse.css `:root` carries the same values.
  static const PayeshTokens minimalLight = PayeshTokens(
    look: PayeshLook.minimal,
    // row 190: a faint grey page under white cards, a darker hint text and stronger hairlines /
    // card frames so the parts of a page are told apart at a glance
    bg: Color(0xFFFAFAFA),
    card: Color(0xFFFFFFFF),
    ink: Color(0xFF09090B),
    muted: Color(0xFF6B6B73),
    line: Color(0xFFD4D4D8),
    frame: Color(0xFFC4C4CC),
    primary: Color(0xFF18181B),
    primary2: Color(0xFF6656F0),
    soft: Color(0xFFF4F4F5),
    success: Color(0xFF16A34A),
    successBg: Color(0xFFF0FDF4),
    danger: Color(0xFFDC2626),
    dangerBg: Color(0xFFFEF2F2),
    warning: Color(0xFFCA8A04),
    warningBg: Color(0xFFFEFCE8),
    info: Color(0xFF6656F0),
    infoBg: Color(0xFFF1EFFE),
    accent: Color(0xFF6656F0),
    ink2: Color(0xFF3F3F46),
    navBg: Color(0xFFF4F4F5),
    track: Color(0xFFE4E4E7),
    onPrimary: Color(0xFFFAFAFA),
  );

  /// «مینیمال حرفه‌ای» — dark (design 2's owner panel): #09090B page, near-white filled primary
  /// with near-black text, lighter violet accent.
  static const PayeshTokens minimalDark = PayeshTokens(
    look: PayeshLook.minimal,
    bg: Color(0xFF09090B),
    card: Color(0xFF0F0F12),
    ink: Color(0xFFFAFAFA),
    muted: Color(0xFF8B8B94),
    line: Color(0xFF2E2E34),
    frame: Color(0xFF3F3F46),
    primary: Color(0xFFFAFAFA),
    primary2: Color(0xFFA598FF),
    soft: Color(0xFF1C1C21),
    success: Color(0xFF4ADE80),
    successBg: Color(0xFF15241D),
    danger: Color(0xFFF87171),
    dangerBg: Color(0xFF26191C),
    warning: Color(0xFFFACC15),
    warningBg: Color(0xFF272212),
    info: Color(0xFFA598FF),
    infoBg: Color(0xFF211F2E),
    accent: Color(0xFFA598FF),
    ink2: Color(0xFFD4D4D8),
    navBg: Color(0xFF0C0C0F),
    track: Color(0xFF26262B),
    onPrimary: Color(0xFF09090B),
  );

  /// «قالب کوییک» — light (client/quicklook.css :root). «داشبورد مدرسه»: green #087E55 on the
  /// soft #EEEFF4 page; white pill cards, hairline #E4E5EA borders, radius 22.
  static const PayeshTokens quicklookLight = PayeshTokens(
    look: PayeshLook.quicklook,
    bg: Color(0xFFEEEFF4),
    card: Color(0xFFFFFFFF),
    ink: Color(0xFF292D37),
    muted: Color(0xFF63646C), // template #a2a3aa — darkened to pass AA on --bg
    line: Color(0xFFE4E5EA),
    frame: Color(0xFFD7D8DE),
    primary: Color(0xFF087E55),
    primary2: Color(0xFF066A47),
    soft: Color(0xFFF2F3F7),
    success: Color(0xFF087E55),
    successBg: Color(0xFFE9F5EF),
    danger: Color(0xFFB42318),
    dangerBg: Color(0xFFFCEAE8),
    warning: Color(0xFFB45309),
    warningBg: Color(0xFFFDEED9),
    info: Color(0xFF6D28D9),
    infoBg: Color(0xFFF1EFFE),
    accent: Color(0xFF087E55),
    ink2: Color(0xFF4C4E58),
    navBg: Color(0xFFFFFFFF),
    track: Color(0xFFE6E7ED),
    onPrimary: Color(0xFFFFFFFF),
  );

  /// «قالب کوییک» — dark (client/quicklook.css `[data-theme="dark"]`). Warm #211713 page,
  /// #2C211B cards, #E0713F filled buttons with dark ink, #F0913F links/accent.
  static const PayeshTokens quicklookDark = PayeshTokens(
    look: PayeshLook.quicklook,
    bg: Color(0xFF211713),
    card: Color(0xFF2C211B),
    ink: Color(0xFFF3E9DD),
    muted: Color(0xFFB8A48F),
    line: Color(0xFF3D2F26),
    frame: Color(0xFF4A3A2E),
    primary: Color(0xFFE0713D),
    primary2: Color(0xFFC05F2E),
    soft: Color(0xFF352820),
    success: Color(0xFF35C07C),
    successBg: Color(0xFF1F3328),
    danger: Color(0xFFFF9D8A),
    dangerBg: Color(0xFF3A201A),
    warning: Color(0xFFF0B429),
    warningBg: Color(0xFF372A12),
    info: Color(0xFFD8B4FE),
    infoBg: Color(0xFF2E2340),
    accent: Color(0xFFF0913F),
    ink2: Color(0xFFE2D5C6),
    navBg: Color(0xFF2C211B),
    track: Color(0xFF352820),
    onPrimary: Color(0xFF2A1A10),
  );

  /// Tokens of [look] for [brightness].
  static PayeshTokens of(PayeshLook look, Brightness brightness) =>
      switch ((look, brightness)) {
        (PayeshLook.minimal, Brightness.light) => minimalLight,
        (PayeshLook.minimal, Brightness.dark) => minimalDark,
        (PayeshLook.quicklook, Brightness.light) => quicklookLight,
        (PayeshLook.quicklook, Brightness.dark) => quicklookDark,
        (PayeshLook.nabd, Brightness.light) => nabdLight,
        (PayeshLook.nabd, Brightness.dark) => nabdDark,
        (_, Brightness.light) => light,
        (_, Brightness.dark) => dark,
      };

  final PayeshLook look;

  /// Second gradient stop (`--primary` → `--primary-2` in pulse.css); = [primary] for classic.
  final Color primary2;

  /// Card glow (pulse.css `--shadow`); transparent for classic (flat cards with a border).
  final Color glow;

  /// Warm accent (pulse.css `--accent`), used only for the background wash; for «مینیمال» the
  /// violet of links, the «اکنون» chip, the ring and today's bar.
  final Color accent;

  /// Row 180 (design 2): secondary text (`--ink2`), navigation surface (`--nav-bg`), slider /
  /// ring track (`--track`) and the text on a filled primary button (`--on-primary`).
  final Color ink2, navBg, track, onPrimary;

  /// Row 190: the outline of a card / section (a step darker than [line], the inner hairlines),
  /// so the boxes of a page stand apart; = [line] for the older looks.
  final Color frame;

  /// Links and accents (violet for «مینیمال»). «کوییک» dark: #F0913F (6.6:1 on cards); «کوییک»
  /// light: #066A47 (the template's own primary-2, 6.0:1 on the page) so links pass WCAG AA —
  /// accents (rings, bars, chips, filled buttons) stay on [accent] #087E55 as in quicklook.css.
  Color get link {
    if (!isMinimal && !isQuicklook) return primary;
    if (isQuicklook) {
      // «کوییک» light links: primary2 #066A47 (6.0:1 on the page); «کوییک» dark links:
      // accent #F0913F. Decide by the page luminance so copyWith/lerp token sets keep
      // the right link colour instead of relying on token identity.
      return bg.computeLuminance() >= 0.5 ? primary2 : accent;
    }
    return accent;
  }

  bool get isNabd => look == PayeshLook.nabd;

  /// Row 179: «مینیمال حرفه‌ای».
  bool get isMinimal => look == PayeshLook.minimal;

  /// Design 2 layout («مینیمال» geometry: flat pill buttons, framed cards); shared by
  /// «مینیمال» and «کوییک» — colours/radii come from the tokens of each look.
  bool get isDesign2 => isMinimal || isQuicklook;

  /// A panel look (نبض or مینیمال) — full component theme instead of the Material defaults.
  bool get isPanel => look != PayeshLook.classic;

  /// «قالب کوییک»: radius 22 (`--radius: 22px`) — the pill-like cards of the template.
  bool get isQuicklook => look == PayeshLook.quicklook;

  /// Card / button radius: 18 for «نبض» (`--radius: 18px`), 10 for «مینیمال», 22 for «کوییک»,
  /// [radius] otherwise.
  double get cardRadius => isNabd
      ? 18
      : (isMinimal ? 10 : (isQuicklook ? 22 : radius));

  /// The active-item / primary-button gradient of the web panels.
  LinearGradient get primaryGradient => LinearGradient(
    begin: AlignmentDirectional.topStart,
    end: AlignmentDirectional.bottomEnd,
    colors: isNabd ? [primary2, primary] : [primary, primary],
  );

  final Color bg, card, ink, muted, line, primary, soft;
  final Color success,
      successBg,
      danger,
      dangerBg,
      warning,
      warningBg,
      info,
      infoBg;

  // ── scale (logical pixels) ─────────────────────────────────────────────
  static const double space1 = 4,
      space2 = 8,
      space3 = 12,
      space4 = 16,
      space5 = 24,
      space6 = 32;
  static const double radius = 14, radiusSmall = 8;

  /// Minimum interactive size (Material / WCAG 2.5.5 target size), both platforms.
  static const double minTouchTarget = 48;

  /// Width breakpoints: phone (Android) → compact; tablet / small window → medium;
  /// Windows desktop window → expanded (navigation rail instead of a bottom bar).
  static const double compactMax = 600, mediumMax = 840;

  static const String fontFamily = 'Vazirmatn';
  static const String fontPackage = 'payesh_ui';

  @override
  PayeshTokens copyWith({Color? primary, Color? bg}) => PayeshTokens(
    bg: bg ?? this.bg,
    card: card,
    ink: ink,
    muted: muted,
    line: line,
    primary: primary ?? this.primary,
    soft: soft,
    success: success,
    successBg: successBg,
    danger: danger,
    dangerBg: dangerBg,
    warning: warning,
    warningBg: warningBg,
    info: info,
    infoBg: infoBg,
    look: look,
    primary2: primary2,
    glow: glow,
    accent: accent,
    ink2: ink2,
    navBg: navBg,
    track: track,
    onPrimary: onPrimary,
    frame: frame,
  );

  @override
  PayeshTokens lerp(PayeshTokens? other, double t) {
    if (other == null) return this;
    Color l(Color a, Color b) => Color.lerp(a, b, t)!;
    return PayeshTokens(
      bg: l(bg, other.bg),
      card: l(card, other.card),
      ink: l(ink, other.ink),
      muted: l(muted, other.muted),
      line: l(line, other.line),
      primary: l(primary, other.primary),
      soft: l(soft, other.soft),
      success: l(success, other.success),
      successBg: l(successBg, other.successBg),
      danger: l(danger, other.danger),
      dangerBg: l(dangerBg, other.dangerBg),
      warning: l(warning, other.warning),
      warningBg: l(warningBg, other.warningBg),
      info: l(info, other.info),
      infoBg: l(infoBg, other.infoBg),
      look: t < 0.5 ? look : other.look,
      primary2: l(primary2, other.primary2),
      glow: l(glow, other.glow),
      accent: l(accent, other.accent),
      ink2: l(ink2, other.ink2),
      navBg: l(navBg, other.navBg),
      track: l(track, other.track),
      onPrimary: l(onPrimary, other.onPrimary),
      frame: l(frame, other.frame),
    );
  }
}

/// Semantic status used by badges / banners; maps to a (foreground, background) token pair.
enum PayeshTone { neutral, success, danger, warning, info }

extension PayeshToneColors on PayeshTokens {
  (Color, Color) tone(PayeshTone t) => switch (t) {
    PayeshTone.neutral => (ink, soft),
    PayeshTone.success => (success, successBg),
    PayeshTone.danger => (danger, dangerBg),
    PayeshTone.warning => (warning, warningBg),
    PayeshTone.info => (info, infoBg),
  };
}

/// Window size class from the shared breakpoints.
enum SizeClass { compact, medium, expanded }

SizeClass sizeClassOf(double width) => width < PayeshTokens.compactMax
    ? SizeClass.compact
    : width < PayeshTokens.mediumMax
    ? SizeClass.medium
    : SizeClass.expanded;
