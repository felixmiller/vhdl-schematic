// Milestone 3 (Yosys handoff): use libghdl through synth.h only, as the
// plugin does. Usage: driver FILE... -e UNIT
// Synthesizes UNIT and lists the modules of the netlist, or prints
// "no module" when GHDL reports an error.
#include <cstdio>
#include <cstring>
#include "ghdl/synth.h"

using namespace GhdlSynth;

static const char *sname_str(Sname s) {
  static char buf[256];
  if (!is_valid(s))
    return "-";
  switch (get_sname_kind(s)) {
  case Sname_User:
  case Sname_System:
    return get_cstr(get_sname_suffix(s));
  default:
    std::snprintf(buf, sizeof buf, "<kind %d>", (int)get_sname_kind(s));
    return buf;
  }
}

int main(int argc, const char **argv) {
  libghdl_init();
  ghdlsynth__init_for_ghdl_synth();
  Module top = ghdl_synth(1, argc - 1, argv + 1);
  if (!is_valid(top)) {
    std::printf("no module\n");
    return 0;
  }
  int n = 0;
  for (Module m = get_first_sub_module(top); is_valid(m); m = get_next_sub_module(m)) {
    if (get_id(m) < Id_User_None)
      continue;
    n++;
    std::printf("module %s: %u inputs, %u outputs\n", sname_str(get_module_name(m)),
                get_nbr_inputs(m), get_nbr_outputs(m));
    for (unsigned i = 0; i < get_nbr_inputs(m); i++)
      std::printf("  in  %s [%u]\n", sname_str(get_input_name(m, i)), get_input_width(m, i));
    for (unsigned i = 0; i < get_nbr_outputs(m); i++)
      std::printf("  out %s [%u]\n", sname_str(get_output_name(m, i)), get_output_width(m, i));
    unsigned ninst = 0, nconst = 0;
    for (Instance inst = get_first_instance(m); is_valid(inst); inst = get_next_instance(inst)) {
      ninst++;
      // Constants: decode a const_uns32 or a const_bit pval.
      Module_Id id = get_id(inst);
      if (id == Id_Const_UB32 || id == Id_Const_UL32) {
        nconst++;
        std::printf("  const %s = %u\n", sname_str(get_instance_name(inst)),
                    get_param_uns32(inst, 0));
      } else if (id == Id_Const_Bit || id == Id_Const_Log) {
        // One 32-bit parameter per word (two per word for Const_Log).
        nconst++;
        std::printf("  %s:", id == Id_Const_Bit ? "const_bit" : "const_log");
        unsigned words = (get_width(get_output(inst, 0)) + 31) / 32;
        for (unsigned k = 0; k < words * (id == Id_Const_Log ? 2 : 1); k++)
          std::printf(" %08x", get_param_uns32(inst, k));
        std::printf("\n");
      }
    }
    // Port attributes: values are Pvals, read through read_pval.
    for (unsigned i = 0; i < get_nbr_outputs(m) + get_nbr_inputs(m); i++) {
      bool out = i < get_nbr_outputs(m);
      unsigned idx = out ? i : i - get_nbr_outputs(m);
      for (Attribute a = out ? get_output_port_first_attribute(m, idx)
                             : get_input_port_first_attribute(m, idx);
           a.id != 0; a = get_attribute_next(a)) {
        Pval p = get_attribute_pval(a);
        unsigned len = get_pval_length(p);
        std::printf("  attribute %s of %s: type %d, %u bits:", get_cstr(get_attribute_name(a)),
                    sname_str(out ? get_output_name(m, idx) : get_input_name(m, idx)),
                    (int)get_attribute_type(a), len);
        for (unsigned w = 0; w < (len + 31) / 32; w++) {
          logic_32 v = read_pval(p, w);
          std::printf(" va=%08x zx=%08x", v.va, v.zx);
        }
        std::printf("\n");
      }
    }
    std::printf("  %u instances, %u constants\n", ninst, nconst);
  }
  std::printf("%d user modules\n", n);
  return 0;
}
