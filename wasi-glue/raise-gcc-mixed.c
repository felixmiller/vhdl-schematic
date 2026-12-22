/* GNAT's raise-gcc.c, from the runtime's own adainclude, for a module that
   also links libc++abi.  The GNAT personality keeps its name,
   __gnat_personality_v0.  On wasm, raise-gcc.c also defines a forwarder
   named __gxx_personality_wasm0, which libc++abi defines for C++: rename
   the forwarder, so that the name stays with libc++abi.  wasm_mixed_eh.c
   calls one of the two.

   Compile with -DIN_RTS -DSTANDALONE -I<runtime>/adainclude, as the
   runtime itself is built.  */

#define __gxx_personality_wasm0 __gnat_cxx_named_personality_wasm0
#include "raise-gcc.c"
