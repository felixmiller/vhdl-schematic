/* Test aid, not part of yosys.wasm: start in the directory named by $PWD.
   wasi-libc starts every program in "/" (WASI preview 1 has no working
   directory), so a program only sees its preopened directory from the top.
   With the host's "/" preopened as "/" and PWD set, this makes relative
   paths, including ones going above the current directory, behave as for
   a native program. Runs after wasi-libc's own constructors.  */
#include <stdlib.h>
#include <unistd.h>

__attribute__((constructor)) static void
start_in_pwd (void)
{
  const char *pwd = getenv ("PWD");
  if (pwd != NULL && pwd[0] == '/')
    chdir (pwd);
}
