/* C side of the toolchain check.
   The setjmp/longjmp part copies the mechanism of GHDL
   src/grt/config/jumps.c on the clang path (_setjmp/_longjmp).  */
#include <setjmp.h>
#include <stdio.h>
#include <string.h>

static int run_env_en;
static jmp_buf run_env;

int
tc_run_through_longjump (int (*func)(void))
{
  int res;

  run_env_en = 1;
  res = _setjmp (run_env);
  if (res == 0)
    res = (*func)();
  run_env_en = 0;
  return res;
}

/* Same body, separate symbol for the convention-C variant on the Ada
   side, so a signature mismatch in one cannot affect the other.  */
int
tc_run_through_longjump_c (int (*func)(void))
{
  return tc_run_through_longjump (func);
}

void
tc_maybe_return_via_longjump (int val)
{
  if (run_env_en)
    _longjmp (run_env, val);
}

/* A plain C frame between two Ada frames.  */
void
tc_call_through_c (void (*cb)(void))
{
  cb ();
}

int
tc_c_write (const char *name, const char *text)
{
  FILE *f = fopen (name, "w");
  if (f == NULL)
    return -1;
  fputs (text, f);
  return fclose (f);
}

int
tc_c_read_line (const char *name, char *buf, int len)
{
  FILE *f = fopen (name, "r");
  if (f == NULL)
    return -1;
  if (fgets (buf, len, f) == NULL)
    {
      fclose (f);
      return -2;
    }
  fclose (f);
  return (int) strlen (buf);
}
