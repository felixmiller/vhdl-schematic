// C++ side of the mixed Ada/C++ runtime check (milestone 2 of the GHDL in
// Yosys port).  One case per run: "main.wasm CASE"; without an argument it
// lists the cases.  Prints one line per check and PASS or FAIL at the end.

#include <cstdio>
#include <cstring>
#include <stdexcept>
#include <string>

extern "C" {
// From gnatbind -Lmixed_
void mixed_init(void);
void mixed_final(void);

typedef int (*int_fn)(int);
int mixed_add(int, int);
int mixed_call_back(int_fn, int);
int mixed_raise_handled(int);
void mixed_put_number(int);
void mixed_raise_out(int);
int mixed_handle_around(int_fn, int);
int mixed_cleanup_around(int_fn, int);
int mixed_guarded_call(int_fn, int);
int mixed_finalized(void);
}

static int failures = 0;

static void check(bool ok, const char *what) {
  std::printf("  %s %s\n", ok ? "ok  " : "FAIL", what);
  if (!ok)
    failures++;
}

static int dtors = 0;
struct Guard {
  ~Guard() { dtors++; }
};

static void cxx_dive(int depth) {
  Guard g;
  if (depth <= 1)
    throw std::runtime_error("cxx deep");
  cxx_dive(depth - 1);
}

static int cxx_twice(int x) { return 2 * x; }

static int cxx_throws(int x) {
  Guard g;
  throw std::runtime_error("callback " + std::to_string(x));
}

static int cxx_calls_raise_out(int x) {
  Guard g;
  mixed_raise_out(x);
  return x;
}

static void case_cxx_throw() {
  dtors = 0;
  bool caught = false;
  try {
    cxx_dive(5);
  } catch (const std::exception &e) {
    caught = std::strcmp(e.what(), "cxx deep") == 0;
  }
  check(caught && dtors == 5, "C++ throw caught 5 frames up, 5 destructors");

  int v = 0;
  try {
    try {
      throw 42;
    } catch (int) {
      throw;
    }
  } catch (int i) {
    v = i;
  } catch (...) {
    v = -1;
  }
  check(v == 42, "C++ rethrow");
}

static void case_ada_raise() {
  int r = mixed_raise_handled(7);
  std::printf("  info raise_handled(7) = %d\n", r);
  check(r == 7, "Ada raise handled 7 frames up, re-raise, 7 finalizations");
}

static void case_calls() {
  check(mixed_add(40, 2) == 42, "C++ calls Ada");
  check(mixed_call_back(cxx_twice, 20) == 41, "Ada calls a C++ callback");
}

static void case_textio() {
  // The runner checks that these lines come out in order.
  std::printf("c1\n");
  mixed_put_number(2);
  std::printf("c3\n");
  mixed_put_number(4);
  std::fputs("c5\n", stdout);
  check(true, "Text_IO and printf written");
}

static void case_sequence() {
  for (int i = 0; i < 3; i++) {
    case_cxx_throw();
    case_ada_raise();
  }
  case_calls();
}

// Crossing cases

static void case_x_ada_out() {
  bool any = false, typed = false;
  try {
    mixed_raise_out(1);
  } catch (...) {
    any = true;
  }
  check(any, "Ada exception caught by C++ catch (...)");
  try {
    mixed_raise_out(2);
  } catch (const std::exception &) {
    typed = true;
  } catch (...) {
    any = true;
  }
  check(!typed && any, "Ada exception skips catch (std::exception &)");
}

static void case_x_ada_through_cxx() {
  dtors = 0;
  int r = mixed_handle_around(cxx_calls_raise_out, 5);
  check(r == 100 && dtors == 1,
        "Ada exception through a C++ frame (destructor) to an Ada handler");
}

static void case_x_cxx_through_ada_cleanup() {
  dtors = 0;
  int before = mixed_finalized();
  bool caught = false;
  try {
    mixed_cleanup_around(cxx_throws, 3);
  } catch (const std::runtime_error &e) {
    caught = std::strcmp(e.what(), "callback 3") == 0;
  }
  check(caught && dtors == 1 && mixed_finalized() == before + 1,
        "C++ exception through an Ada frame with finalization only");
}

static void case_x_cxx_through_ada_handler() {
  bool caught = false;
  try {
    mixed_guarded_call(cxx_throws, 4);
  } catch (const std::runtime_error &e) {
    caught = std::strcmp(e.what(), "callback 4") == 0;
  }
  check(caught, "C++ exception through an Ada frame with a handler");
}

struct Case {
  const char *name;
  void (*fn)();
};

static const Case cases[] = {
    {"cxx_throw", case_cxx_throw},
    {"ada_raise", case_ada_raise},
    {"calls", case_calls},
    {"textio", case_textio},
    {"sequence", case_sequence},
    {"x_ada_out", case_x_ada_out},
    {"x_ada_through_cxx", case_x_ada_through_cxx},
    {"x_cxx_through_ada_cleanup", case_x_cxx_through_ada_cleanup},
    {"x_cxx_through_ada_handler", case_x_cxx_through_ada_handler},
};

int main(int argc, char **argv) {
  if (argc < 2) {
    for (const Case &c : cases)
      std::printf("%s\n", c.name);
    return 0;
  }
  mixed_init();
  for (const Case &c : cases)
    if (std::strcmp(c.name, argv[1]) == 0) {
      c.fn();
      mixed_final();
      std::printf("%s %s\n", failures ? "FAIL" : "PASS", c.name);
      return failures ? 1 : 0;
    }
  std::printf("unknown case %s\n", argv[1]);
  return 2;
}
