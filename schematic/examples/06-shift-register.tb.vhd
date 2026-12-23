-- Testbench: asynchronous reset, then shift in 1-0-1-1-0-0-1-1
library ieee;
use ieee.std_logic_1164.all;

entity shift_register_tb is
end entity;

architecture sim of shift_register_tb is
  signal clk, rst, en, din : std_logic := '0';
  signal q                 : std_logic_vector(7 downto 0);
  constant pattern         : std_logic_vector(7 downto 0) := "10110011";
begin
  dut : entity work.shift_register port map (clk => clk, rst => rst, en => en, din => din, q => q);

  clk <= not clk after 5 ns;

  process
  begin
    rst <= '1';
    wait for 12 ns;
    rst <= '0';
    en  <= '1';
    for i in 7 downto 0 loop
      din <= pattern(i);
      wait until rising_edge(clk);
    end loop;
    en <= '0';
    wait for 1 ns;
    assert q = pattern report "q should be " & to_string(pattern) severity error;
    wait for 20 ns;
    rst <= '1';  -- asynchronous: clears q at once
    wait for 1 ns;
    assert q = "00000000" report "reset should clear q" severity error;
    report "done";
    std.env.finish;
  end process;
end architecture;
