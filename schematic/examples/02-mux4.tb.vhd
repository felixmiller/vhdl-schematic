-- Testbench: every select value with a few data patterns
library ieee;
use ieee.std_logic_1164.all;
use ieee.numeric_std.all;

entity mux4_tb is
end entity;

architecture sim of mux4_tb is
  signal d   : std_logic_vector(3 downto 0);
  signal sel : std_logic_vector(1 downto 0);
  signal y   : std_logic;
begin
  dut : entity work.mux4 port map (d => d, sel => sel, y => y);

  process
    type patterns_t is array (natural range <>) of std_logic_vector(3 downto 0);
    constant patterns : patterns_t := ("0001", "0010", "0100", "1000", "1010", "0110");
  begin
    for p in patterns'range loop
      d <= patterns(p);
      for s in 0 to 3 loop
        sel <= std_logic_vector(to_unsigned(s, 2));
        wait for 10 ns;
        assert y = patterns(p)(s) report "wrong input selected" severity error;
      end loop;
    end loop;
    report "done";
    std.env.finish;
  end process;
end architecture;
