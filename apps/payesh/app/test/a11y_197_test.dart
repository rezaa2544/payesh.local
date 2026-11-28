// Row 197 (Q13 / F5): on the real phone every form's input was an EditText with no name, so a
// screen reader could not say what a box is for. This walks the semantics tree of every page
// of the navigation (and the main add/edit forms) and fails on any text field without a label.
import 'package:flutter/material.dart';
import 'package:flutter/semantics.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:payesh_app/src/app.dart';
import 'package:payesh_app/src/pulse/web.dart';
import 'package:payesh_ui/payesh_ui.dart';

import 'nav_support.dart';
import 'school_support.dart';

Future<void> seed(MemorySchool s) async {
  await s.put('classes', 5, {'name': 'دهم الف'});
  await s.put('subjects', 41, {'name': 'ریاضی'});
  await s.put('users', 21, {
    'name': 'بهار سعیدی',
    'role': 'student',
    'class_id': 5,
    'grade': 'دهم',
  });
  await s.put('users', 22, {'name': 'نیما', 'role': 'student', 'class_id': 5});
}

/// Text fields (EditText) and selects that TalkBack would read without any name.
List<String> unlabeled(WidgetTester tester) {
  final out = <String>[];
  void walk(SemanticsNode x) {
    final d = x.getSemanticsData();
    final f = d.flagsCollection;
    if (!x.isInvisible && !x.isMergedIntoParent) {
      final named = '${d.label}${d.hint}${d.tooltip}'.trim().isNotEmpty;
      if (f.isTextField && !named) {
        out.add('textField#${x.id} value=«${d.value}»');
      }
    }
    x.visitChildren((c) {
      walk(c);
      return true;
    });
  }

  walk(
    tester.binding.renderViews.first.owner!.semanticsOwner!.rootSemanticsNode!,
  );
  return out;
}

/// Opens the form behind [key] on [route] (when the page has it), audits it and goes back.
Future<List<String>> auditForm(
  WidgetTester tester,
  String route,
  String key,
) async {
  await openPage(tester, route);
  final f = find.byKey(Key(key));
  if (f.evaluate().isEmpty) return ['$route: no «$key»'];
  await tester.ensureVisible(f.first);
  await tester.tap(f.first);
  await settleAsync(tester);
  final fields = find.byType(EditableText).evaluate().length;
  final u = unlabeled(tester);
  final nav = tester.state<NavigatorState>(find.byType(Navigator).last);
  if (nav.canPop()) {
    nav.pop();
    await settleAsync(tester);
  }
  return [
    if (fields == 0) '$route/$key: the form showed no field',
    for (final x in u) '$route/$key: $x',
  ];
}

void main() {
  testWidgets('A11Y-197-00 the audit itself: WebField / FieldBox(label) / labelText / hint are named; '
      'NEG a bare field is reported', (tester) async {
    final h = tester.ensureSemantics();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Column(
            children: [
              WebField(
                label: 'نام',
                child: TextField(decoration: webInput()),
              ),
              FieldBox(
                label: 'ظرفیت',
                child: TextField(decoration: webInput()),
              ),
              const TextField(decoration: InputDecoration(labelText: 'رمز')),
              TextField(decoration: webInput(hint: 'جست‌وجو')),
            ],
          ),
        ),
      ),
    );
    expect(unlabeled(tester), isEmpty);
    final names = <String>[];
    void walk(SemanticsNode x) {
      final d = x.getSemanticsData();
      if (d.flagsCollection.isTextField) names.add(d.label);
      x.visitChildren((c) {
        walk(c);
        return true;
      });
    }

    walk(
      tester
          .binding
          .renderViews
          .first
          .owner!
          .semanticsOwner!
          .rootSemanticsNode!,
    );
    expect(names, ['نام', 'ظرفیت', 'رمز', 'جست‌وجو']);
    // the visible WebField caption is not read a second time
    expect(find.bySemanticsLabel('نام'), findsOneWidget);
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(body: TextField(decoration: webInput())),
      ),
    );
    expect(unlabeled(tester), hasLength(1), reason: 'NEG: a bare field');
    h.dispose();
  });

  testWidgets('A11Y-197-01 F5 every page of the manager navigation and the main add/edit forms: '
      'no text field without a label', (tester) async {
    final h = tester.ensureSemantics();
    tallView(tester);
    await bootSchool(tester, role: 'manager', seed: seed);
    final bad = <String>[];
    var pages = 0;
    for (final e in webNavConfig('manager')) {
      final route = e.$1;
      await revealNav(tester, route);
      if (navOf(route).evaluate().isEmpty) continue;
      await openPage(tester, route);
      pages++;
      bad.addAll([for (final x in unlabeled(tester)) '$route: $x']);
    }
    expect(pages, greaterThan(10));
    for (final (route, key) in [
      ('users', 'usr-add'),
      ('home', 'dash-new-notice'),
    ]) {
      bad.addAll(await auditForm(tester, route, key));
    }
    expect(bad, isEmpty);
    h.dispose();
  });
}
