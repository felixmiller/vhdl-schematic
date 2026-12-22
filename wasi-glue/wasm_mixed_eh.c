/* Personality dispatch for one wasm32 module that contains both Ada
   (GNAT-LLVM runtime) and C++ (libc++abi) code, with native wasm exceptions.
   Link with -Wl,--wrap=_Unwind_CallPersonality.

   LLVM's WasmEHPrepare makes every landing pad that may catch call
   _Unwind_CallPersonality (exn), after storing the landing pad index and
   the function's LSDA in the global __wasm_lpad_context.  The personality
   writes the matching handler (the selector) back into it.  libunwind's
   _Unwind_CallPersonality, and the GNAT runtime's copy of it, always call
   __gxx_personality_wasm0: libc++abi's C++ personality.  It cannot handle
   Ada handlers, so this replacement calls the GNAT personality for Ada
   exceptions.  The rest of the layer (__wasm_lpad_context,
   _Unwind_RaiseException, ...) stays with libunwind.

   Wasm does not record which personality a function was compiled with, so
   the personality is chosen by the class of the exception.  That is exact
   while an exception stays within frames of its own language.  Across the
   boundary:
   - Ada exception in a C++ frame: destructors run, catch (...) catches it,
     typed catch clauses do not match.
   - C++ exception in an Ada frame: libc++abi reads the Ada frame's handler
     choices as C++ catch types.  Finalization-only frames are fine, but an
     Ada exception handler makes libc++abi call through an Ada exception id
     as if it were a std::type_info.  C++ exceptions must not propagate into
     Ada code that has handlers.  */

#include <stdint.h>
#include <unwind.h>

/* "GNU-Ada\0", the class of GNAT exception occurrences.  */
#define GNAT_EXCEPTION_CLASS 0x474e552d41646100ULL

typedef _Unwind_Reason_Code personality_fn (int, _Unwind_Action,
                                            _Unwind_Exception_Class,
                                            struct _Unwind_Exception *,
                                            struct _Unwind_Context *);

extern personality_fn __gnat_personality_v0;   /* GNAT runtime */
extern personality_fn __gxx_personality_wasm0; /* libc++abi */

/* Name and layout fixed by LLVM (WasmEHPrepare); defined by libunwind.  */
struct wasm_lpad_context
{
  uintptr_t lpad_index;   /* in: landing pad, index into the LSDA */
  uintptr_t lsda;         /* in: LSDA of the function */
  uintptr_t selector;     /* out: handler chosen by the personality */
};

extern struct wasm_lpad_context __wasm_lpad_context;

_Unwind_Reason_Code __wrap__Unwind_CallPersonality (void *exception_ptr);

_Unwind_Reason_Code
__wrap__Unwind_CallPersonality (void *exception_ptr)
{
  struct _Unwind_Exception *exc = exception_ptr;
  personality_fn *personality
    = exc->exception_class == GNAT_EXCEPTION_CLASS
      ? __gnat_personality_v0 : __gxx_personality_wasm0;

  __wasm_lpad_context.selector = 0;

  /* Wasm unwinding has a single phase: the personality is called once,
     from the landing pad, and installs the handler itself.  */
  return personality (1, _UA_SEARCH_PHASE, exc->exception_class, exc,
                      (struct _Unwind_Context *) &__wasm_lpad_context);
}
