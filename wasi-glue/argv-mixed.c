/* GNAT's argv.c, from the runtime's own adainclude, for a program whose
   main is not Ada.  The WASI runtime builds its argv.o from wasi_argv.c,
   which adds __main_argc_argv (the wasm name of a C main) to start an Ada
   main program; that clashes with the C++ main.  This object provides
   gnat_argc, gnat_argv and the argument accessors without it.  Link it
   before libgnat.a.

   Compile with -DIN_RTS -DSTANDALONE -I<runtime>/adainclude, as the
   runtime itself is built.  */

#include "argv.c"
